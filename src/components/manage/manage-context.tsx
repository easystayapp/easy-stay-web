"use client";

import type { Unsubscribe } from "firebase/firestore";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useToast } from "@/hooks/use-toast";
import { firebaseAuth, firestoreDb } from "@/lib/client/firebase";
import type { Complaint, Visit } from "@/lib/manage/community";
import type { RentMonth } from "@/lib/manage/extras";
import type { Invite } from "@/lib/manage/models";
import { type Entitlement, type PlanRequest, entitlement, entitlementAt, nextPlanChange } from "@/lib/manage/plans";
import { type Account, type Caretaking, type ManageRepo, type OwnerData, type Scope, WorkerError, type WorkerEvent, createManageRepo, scopeKey } from "@/lib/manage/repo";
import { type ToolsRepo, createToolsRepo } from "@/lib/manage/repo-tools";
import { type Dashboard, joinDashboard } from "@/lib/manage/views";
import { LIVE_EMPTY, createLiveStore } from "./live-store";

interface ManageValue {
  /** The signed-in person. */
  uid: string;
  /** A verified owner with owner tools on. False for someone who only looks after other owners' places. */
  isOwner: boolean;
  /** The signed-in person owns this (a building, or anything that names its owner): they may do what only owners can. */
  owns: (x: { ownerId: string }) => boolean;
  /** The places they look after for other owners. Null until loaded. */
  caring: Caretaking | null;
  /**
   * They live in a place as a tenant now (a linked stay with no move-out recorded), so they can't
   * accept a caretaker invite. Null until loaded.
   */
  livingAsTenant: boolean | null;
  /** What the live lists cover: all they own, plus the places they look after. */
  scope: Scope;
  /** Changes when `scope` does: part of the key of a live list read for it. */
  scopeKey: string;
  repo: ManageRepo;
  /** Complaints, the notice board, visits and the premium tools. */
  tools: ToolsRepo;
  /** The buildings, rooms, tenants and listings they manage (their own and the ones they look after), kept current. Null while the first load runs. */
  data: Dashboard | null;
  error: string | null;
  /** The time the data was last joined: what "today" and "this month" mean on screen. */
  now: number;
  /**
   * What the owner's plan unlocks, right now: it is looked at again the moment the free premium or a
   * plan runs out, so a page left open locks on time. Until their account has loaded, the free trial
   * is assumed (nothing flashes as locked).
   */
  plan: Entitlement;
  /**
   * The premium tools are locked for the signed-in owner's own places: no free trial or plan. Never
   * for someone who only looks after other owners' places: there the rules check each owner's plan.
   */
  premiumLocked: boolean;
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

const NOT_CARING: Caretaking = { working: [], paused: [] };

/** The longest a browser timer can wait (about 24 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * `loaded` as it stands now. The free premium and a paid plan end by the clock, not by a change to the
 * account, so this looks again at that moment (and when a sleeping laptop or a background tab wakes up,
 * as their timers run late).
 */
function useEntitlementNow(loaded: Entitlement): Entitlement {
  const [now, setNow] = useState(() => Date.now());
  const plan = entitlementAt(loaded, now);
  const next = nextPlanChange(plan);
  useEffect(() => {
    if (next === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      if (Date.now() >= next) setNow(Date.now());
    };
    const wait = () => {
      timer = setTimeout(() => (Date.now() >= next ? look() : wait()), Math.min(Math.max(0, next - Date.now()) + 250, MAX_TIMER_MS));
    };
    wait();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [next]);
  return plan;
}

/**
 * Subscribes to everything the signed-in person manages and offers the repository to change it:
 * what they own (when `isOwner`) and the buildings other owners asked them to look after.
 */
export function ManageProvider({ uid, isOwner, children }: { uid: string; isOwner: boolean; children: React.ReactNode }) {
  const [repo] = useState(makeRepo);
  const [tools] = useState(makeTools);
  const [state, setState] = useState<{ raw: OwnerData | null; error: string | null; now: number }>(() => ({ raw: null, error: null, now: Date.now() }));

  const [caring, setCaring] = useState<Caretaking | null>(null);
  const [tenant, setTenant] = useState<{ uid: string; living: boolean } | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [assumed] = useState(trialAssumed);
  const [planRequest, setPlanRequest] = useState<PlanRequest | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [rentToConfirm, setRentToConfirm] = useState<RentMonth[]>([]);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);

  useEffect(() => repo.observeCaretaking(uid, setCaring, () => setCaring((c) => c ?? NOT_CARING)), [repo, uid]);
  useEffect(() => repo.observeLivingAsTenant(uid, (living) => setTenant({ uid, living })), [repo, uid]);
  const livingAsTenant = tenant?.uid === uid ? tenant.living : null;

  // The buildings to load, as text: the effects below start over only when this set changes, not
  // each time one of the buildings is edited.
  const working = caring?.working;
  const caredKey = (working ?? []).map((b) => `${b.id}:${b.ownerId}`).join(",");
  const scope = useMemo<Scope>(
    () => ({ owner: isOwner ? uid : null, cared: caredKey === "" ? [] : caredKey.split(",").map((x) => x.split(":")[0]) }),
    [isOwner, uid, caredKey],
  );

  useEffect(() => {
    const quiet = () => {};
    const stops = [
      repo.observeAccount(uid, setAccount, quiet),
      repo.observeInvites(scope, setInvites, quiet),
      repo.observeRentToConfirm(scope, setRentToConfirm, quiet),
      tools.observeComplaints(scope, setComplaints, quiet),
      // Plans, visits and the waitlist are the owner's own.
      ...(isOwner ? [repo.observePlanRequest(uid, setPlanRequest), tools.observeVisits(uid, setVisits, quiet)] : []),
    ];
    return () => stops.forEach((stop) => stop());
  }, [repo, tools, uid, isOwner, scope]);

  useEffect(
    () =>
      repo.observeManaged(
        isOwner ? uid : null,
        caredKey === "" ? [] : caredKey.split(",").map((x) => ({ id: x.split(":")[0], ownerId: x.split(":")[1] })),
        (raw) => setState({ raw, error: null, now: Date.now() }),
        (e) => setState((s) => ({ ...s, error: e.message })),
      ),
    [repo, uid, isOwner, caredKey],
  );

  const { raw, error, now } = state;
  const data = useMemo(() => (raw ? joinDashboard([...raw.buildings, ...(working ?? [])], raw.units, raw.tenancies, raw.listings, now) : null), [raw, working, now]);

  const plan = useEntitlementNow(account?.entitlement ?? assumed);
  const value = useMemo(() => {
    return {
      uid,
      isOwner,
      owns: (x: { ownerId: string }) => isOwner && x.ownerId === uid,
      caring,
      livingAsTenant,
      scope,
      scopeKey: scopeKey(scope),
      repo,
      tools,
      data,
      error,
      now,
      plan,
      premiumLocked: isOwner && !plan.premiumOn,
      settings: account?.settings ?? null,
      email: firebaseAuth().currentUser?.email?.toLowerCase() ?? null,
      planRequest,
      invites,
      rentToConfirm,
      complaints,
      visits,
    };
  }, [uid, isOwner, caring, livingAsTenant, scope, repo, tools, data, error, now, account, plan, planRequest, invites, rentToConfirm, complaints, visits]);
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

/** Live lists shared between pages (src/components/manage/live-store.ts). */
const liveLists = createLiveStore();
let liveListsWired = false;

/** Once per tab: signing out, or into another account, stops the lists read for the last one. */
function wireLiveLists() {
  if (liveListsWired) return;
  liveListsWired = true;
  firebaseAuth().onAuthStateChanged((u) => liveLists.forgetOthers(u?.uid ?? ""));
}

/**
 * A live list that only some pages need (expenses, staff, the notice board…). Pages showing the
 * same `key` share one listener, and it stays up for two minutes after the last of them closes, so
 * going back shows the list at once without reading it all again. `data` is null until the first
 * answer. `key` must stand for everything `subscribe` closes over (building, day, scopeKey…); the
 * signed-in account is added to it here.
 */
export function useLive<T>(subscribe: (onData: (v: T) => void, onError: (e: Error) => void) => Unsubscribe, key: string): { data: T | null; error: string | null } {
  const uid = useContext(ManageCtx)?.uid ?? firebaseAuth().currentUser?.uid ?? "";
  const shared = `${uid}|${key}`;
  const watch = useCallback(
    (onChange: () => void) => {
      wireLiveLists();
      return liveLists.watch(shared, uid, subscribe, onChange);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` (in `shared`) stands for what `subscribe` closes over
    [shared],
  );
  // A list for another key (another building, another day) is a different entry, so it never shows here.
  return useSyncExternalStore(watch, () => liveLists.snapshot<T>(shared), () => LIVE_EMPTY);
}

/** Sends one picture to the Worker's folder of the signed-in owner (stays, meters, docs, or "properties" for food photos). */
export async function uploadWorkerFile(folder: "stays" | "meters" | "docs" | "properties", file: File): Promise<{ url: string; key: string }> {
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
