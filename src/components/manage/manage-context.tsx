"use client";

import type { Unsubscribe } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { firebaseAuth, firestoreDb } from "@/lib/client/firebase";
import type { Complaint, Visit } from "@/lib/manage/community";
import type { RentMonth } from "@/lib/manage/extras";
import type { Invite } from "@/lib/manage/models";
import { type Entitlement, type PlanRequest, entitlement } from "@/lib/manage/plans";
import { type Account, type ManageRepo, WorkerError, type WorkerEvent, createManageRepo } from "@/lib/manage/repo";
import { type ToolsRepo, createToolsRepo } from "@/lib/manage/repo-tools";
import { type Dashboard, joinDashboard } from "@/lib/manage/views";

interface ManageValue {
  ownerId: string;
  repo: ManageRepo;
  /** Complaints, the notice board, visits and the premium tools. */
  tools: ToolsRepo;
  /** The owner's buildings, rooms, tenants and listings, kept current. Null while the first load runs. */
  data: Dashboard | null;
  error: string | null;
  /** The time the data was last joined: what "today" and "this month" mean on screen. */
  now: number;
  /** What the owner's plan unlocks. Until their account has loaded, the free trial is assumed (nothing flashes as locked). */
  plan: Entitlement;
  /** The numbers that go on listings; null until loaded or when the owner hasn't set them. */
  settings: Account["settings"];
  /** The owner's sign-in email, lower case (a caretaker invite can't be their own). */
  email: string | null;
  /** The plan the owner asked EasyStay for, if they are waiting for a call. */
  planRequest: PlanRequest | null;
  /** Invite codes that tenants haven't used. */
  invites: Invite[];
  /** Rent that tenants reported paying by UPI, waiting for the owner's answer. */
  rentToConfirm: RentMonth[];
  /** Every complaint about the owner's properties (the sidebar counts the ones waiting for an answer). */
  complaints: Complaint[];
  /** Every visit request for the owner's listings. */
  visits: Visit[];
}

const ManageCtx = createContext<ManageValue | null>(null);

export function useManage(): ManageValue {
  const v = useContext(ManageCtx);
  if (!v) throw new Error("useManage must be used inside <ManageProvider>");
  return v;
}

/** A request the Worker answers (a reminder, a plan request): its JSON, or a WorkerError with its code. */
export async function callWorker(type: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const token = await firebaseAuth().currentUser?.getIdToken();
  if (!token) throw new WorkerError(401, "missing_token");
  let res: Response;
  try {
    res = await fetch("/api/worker/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...payload, type }),
      keepalive: true,
    });
  } catch {
    throw new WorkerError(0, "offline");
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; status?: number; error?: string; data?: Record<string, unknown> } | null;
  if (res.ok && body?.ok) return body.data ?? {};
  throw new WorkerError(body?.status ?? res.status, body?.error ?? "error");
}

/** The change is already saved; the Worker is only told so feeds and tenants hear about it. */
const sendEvent = (e: WorkerEvent) =>
  void callWorker(e.type, { ...e }).catch(() => {
    /* without the event the app still catches up within about half an hour */
  });

const deps = () => ({ db: firestoreDb(), uid: () => firebaseAuth().currentUser?.uid ?? null, now: Date.now, event: sendEvent, call: callWorker });
const makeRepo = () => createManageRepo(deps());
const makeTools = () => createToolsRepo(deps());
/** Before users/{uid} has loaded: the free trial, as for an owner whose trial hasn't started. */
const trialAssumed = () => entitlement(Date.now(), null, null);

/** Subscribes to everything the signed-in owner manages and offers the repository to change it. */
export function ManageProvider({ ownerId, children }: { ownerId: string; children: React.ReactNode }) {
  const [repo] = useState(makeRepo);
  const [tools] = useState(makeTools);
  const [state, setState] = useState<{ data: Dashboard | null; error: string | null; now: number }>(() => ({ data: null, error: null, now: Date.now() }));

  const [account, setAccount] = useState<Account | null>(null);
  const [assumed] = useState(trialAssumed);
  const [planRequest, setPlanRequest] = useState<PlanRequest | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [rentToConfirm, setRentToConfirm] = useState<RentMonth[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);

  useEffect(() => {
    const quiet = () => {};
    const stops = [
      repo.observeAccount(ownerId, setAccount, quiet),
      repo.observePlanRequest(ownerId, setPlanRequest),
      repo.observeInvites(ownerId, setInvites, quiet),
      repo.observeRentToConfirm(ownerId, setRentToConfirm, quiet),
      tools.observeComplaints(ownerId, setComplaints, quiet),
      tools.observeVisits(ownerId, setVisits, quiet),
    ];
    return () => stops.forEach((stop) => stop());
  }, [repo, tools, ownerId]);

  useEffect(
    () =>
      repo.observeOwner(
        ownerId,
        (d) => {
          const now = Date.now();
          setState({ data: joinDashboard(d.buildings, d.units, d.tenancies, d.listings, now), error: null, now });
        },
        (e) => setState((s) => ({ ...s, error: e.message })),
      ),
    [repo, ownerId],
  );

  const value = useMemo(
    () => ({
      ownerId,
      repo,
      tools,
      ...state,
      plan: account?.entitlement ?? assumed,
      settings: account?.settings ?? null,
      email: firebaseAuth().currentUser?.email?.toLowerCase() ?? null,
      planRequest,
      invites,
      rentToConfirm,
      complaints,
      visits,
    }),
    [ownerId, repo, tools, state, account, assumed, planRequest, invites, rentToConfirm, complaints, visits],
  );
  return <ManageCtx.Provider value={value}>{children}</ManageCtx.Provider>;
}

/** Runs a change with a busy flag; says what happened in a toast and returns whether it worked. */
export function useManageAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Something went wrong. Please try again.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/**
 * A live list that only one page needs (expenses, staff, the notice board…): subscribed while the
 * page is open. `data` is null until the first answer. `subscribe` must be stable or keyed by `key`.
 */
export function useLive<T>(subscribe: (onData: (v: T) => void, onError: (e: Error) => void) => Unsubscribe, key: string): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null });
  useEffect(
    () =>
      subscribe(
        (data) => setState({ key, data, error: null }),
        (e) => setState((s) => ({ key, data: s.key === key ? s.data : null, error: e.message })),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for what `subscribe` closes over
    [key],
  );
  // A list loaded for another key (another building, another day) is not this one's.
  return state.key === key ? { data: state.data, error: state.error } : { data: null, error: null };
}

/** Sends one picture to the Worker's folder of the signed-in owner (stays, meters or docs). */
export async function uploadWorkerFile(folder: "stays" | "meters" | "docs", file: File): Promise<{ url: string; key: string }> {
  const token = await firebaseAuth().currentUser?.getIdToken();
  if (!token) throw new Error("Please sign in again.");
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`/api/worker/upload?folder=${folder}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { url?: string; key?: string; error?: { message?: string } } | null;
  if (!res?.ok || !body?.url || !body.key) throw new Error(body?.error?.message ?? "The upload didn’t go through. Check your connection and try again.");
  return { url: body.url, key: body.key };
}

/** A tenant document's picture as a local address the page can show; revoke it when done. */
export async function tenantDocUrl(fileKey: string): Promise<string> {
  const token = await firebaseAuth().currentUser?.getIdToken();
  if (!token) throw new Error("Please sign in again.");
  const res = await fetch(`/api/worker/docs?key=${encodeURIComponent(fileKey)}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res?.ok) throw new Error("Couldn’t open this document. Check your connection and try again.");
  return URL.createObjectURL(await res.blob());
}
