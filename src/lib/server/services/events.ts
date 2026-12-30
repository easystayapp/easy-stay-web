/**
 * Tells the EasyStay Worker what happened, so it can refresh the city feed,
 * update stars and notify people (saved-listing alerts, new enquiries, admins
 * about owner requests). Sent from the server with the caller's ID token: the
 * Worker allows no browser calls.
 *
 * Always sent after the database write has succeeded, and never undoes it: a
 * failed event is only logged. Without events the app still catches up within
 * about 35 minutes, but nobody is notified.
 */
import { after } from "next/server";
import { DomainError } from "@/lib/domain/errors";
import type { Property } from "@/lib/domain/types";
import type { AuthUser } from "../auth";
import type { Repositories } from "../repositories";
import { getCatalog } from "./content";

export type WorkerEvent =
  | { type: "listing"; id: string; city: string }
  | { type: "contact"; id: string }
  | { type: "rating"; id: string }
  | { type: "report"; id: string }
  | { type: "owner_request" };

/** The production project's Worker. A Worker accepts the sign-ins of one Firebase project only. */
const DEFAULT_WORKER_URL = "https://easystay-worker.easystayapp.workers.dev";

/** The project that Worker belongs to. */
const DEFAULT_WORKER_PROJECT = "easy-stay-b8014";

/**
 * `EASYSTAY_WORKER_URL` names the Worker; "off" disables events. Without it only the production
 * project has one: any other (testing) must name its own, or its events would go to production's. They
 * are off by default against the Auth emulator, whose tokens the Worker rejects.
 */
export function workerUrl(): string | null {
  const v = process.env.EASYSTAY_WORKER_URL?.trim();
  if (v === "off") return null;
  if (v) return v.replace(/\/+$/, "");
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) return null;
  const project = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  return !project || project === DEFAULT_WORKER_PROJECT ? DEFAULT_WORKER_URL : null;
}

async function post(auth: AuthUser, event: WorkerEvent): Promise<void> {
  const base = workerUrl();
  if (!base) return;
  try {
    const res = await fetch(`${base}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.idToken}` },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!res.ok) console.warn(`[events] ${event.type} → ${res.status} ${(await res.text()).slice(0, 200)}`);
  } catch (e) {
    console.warn(`[events] ${event.type} failed:`, e instanceof Error ? e.message : e);
  }
}

/** Sends the event once the response has gone out (or right away outside a request, e.g. scripts). */
export function sendEvent(auth: AuthUser, event: WorkerEvent): void {
  try {
    after(() => post(auth, event));
  } catch {
    void post(auth, event);
  }
}

/** Listing published, edited, paused, rented, reposted or deleted. Web drafts are invisible to the app: no event. */
export async function sendListingEvent(repos: Repositories, auth: AuthUser, p: Pick<Property, "id" | "location">) {
  // The Worker keys feeds by the stored city name ("Delhi-NCR (Gurugram & Noida)"), not the web's short label.
  const cities = (await getCatalog(repos).catch(() => null))?.cities ?? [];
  const city = cities.find((c) => c.label === p.location.city || c.name === p.location.city)?.name ?? p.location.city;
  sendEvent(auth, { type: "listing", id: p.id, city });
}

/**
 * What the browser may send through /api/worker/events (the Worker allows no browser calls), and
 * the fields each type carries. Property management and My Stay write to Firestore directly, then
 * report what changed, as the app does; a few requests (reminders, plan requests, stay photos,
 * linking a stay, "I've paid") are done by the Worker itself. The Worker trusts nothing in the body: it checks every id against Firestore.
 */
const RELAYED: Record<string, readonly string[]> = {
  listing: ["id", "city"],
  rent_marked: ["id"],
  complaint: ["id"],
  notice: ["id"],
  visit: ["id"],
  remind: ["id"],
  remind_all: [],
  plan_request: ["tier"],
  stay_photo: ["id", "stage", "url", "remove"],
  doc_delete: ["id"],
  feature: ["id"],
  caretaker_invites: [],
  caretaker_accept: ["id"],
  // My Stay: a tenant links their account with the owner's 6-digit code, reports rent paid by UPI
  // (the UTR and/or their screenshot's link) and gives or withdraws a move-out notice.
  invite_check: ["id"],
  invite_redeem: ["id"],
  rent_sent: ["id", "utr", "proof"],
  stay_notice: ["id", "date"],
  stay_notice_withdraw: ["id"],
  away: ["id"],
};
const NEEDS_NO_ID = new Set(["remind_all", "plan_request", "caretaker_invites"]);
const relayable = (v: unknown) => v === true || (typeof v === "string" && v.length > 0 && v.length <= 500);

/** The Worker's answer: its JSON on success, otherwise its status and error code ("offline" when unreachable or off). */
export interface Relayed {
  ok: boolean;
  status: number;
  error?: string;
  data?: Record<string, unknown>;
}

/** Forwards one allowed event or request with the caller's own ID token. */
export async function relayEvent(auth: AuthUser, body: Record<string, unknown>): Promise<Relayed> {
  const type = typeof body.type === "string" ? body.type : "";
  const fields = Object.hasOwn(RELAYED, type) ? RELAYED[type] : null;
  if (!fields) throw new DomainError("invalid_input", "Unknown event.");
  const payload: Record<string, unknown> = { type };
  for (const f of fields) if (relayable(body[f])) payload[f] = body[f];
  if (!NEEDS_NO_ID.has(type) && typeof payload.id !== "string") throw new DomainError("invalid_input", "Missing id.");
  const base = workerUrl();
  if (!base) return { ok: false, status: 0, error: "offline" };
  try {
    const res = await fetch(`${base}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.idToken}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && data && typeof data === "object") return { ok: true, status: res.status, data };
    const error = typeof data?.error === "string" ? data.error.slice(0, 60) : "error";
    console.warn(`[events] relayed ${type} → ${res.status} ${error}`);
    return { ok: false, status: res.status, error };
  } catch (e) {
    console.warn(`[events] relayed ${type} failed:`, e instanceof Error ? e.message : e);
    return { ok: false, status: 0, error: "offline" };
  }
}
