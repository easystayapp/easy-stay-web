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

const DEFAULT_WORKER_URL = "https://easystay-worker.easystayapp.workers.dev";

/**
 * `EASYSTAY_WORKER_URL` overrides the Worker; "off" disables events. They are
 * off by default against the Auth emulator, whose tokens the Worker rejects.
 */
export function workerUrl(): string | null {
  const v = process.env.EASYSTAY_WORKER_URL?.trim();
  if (v === "off") return null;
  if (v) return v.replace(/\/+$/, "");
  return process.env.FIREBASE_AUTH_EMULATOR_HOST ? null : DEFAULT_WORKER_URL;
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
