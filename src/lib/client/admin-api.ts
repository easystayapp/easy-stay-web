"use client";

import type { UploadTicket, UploadedPhoto } from "@/types/api";
import { firebaseAuth } from "./firebase";

export class AdminApiError extends Error {
  /**
   * `status` is 0 when the API was never reached (no connection, a call that hung).
   * `details`: problems by field, when the server sent them (a refused form).
   * `code`: the API's error code ("invalid_input", "conflict", ...), when it sent one.
   */
  constructor(public status: number, message: string, public details: Record<string, string> | null = null, public code: string | null = null) {
    super(message);
  }
}

/** Fired on window when the API answers 401: the sign-in is no longer accepted. The shell asks the admin to sign in again. */
export const ADMIN_SESSION_EXPIRED = "admin:session-expired";
/** What a call that never reached the API says, whatever the browser called it. */
export const ADMIN_OFFLINE = "Couldn’t reach EasyStay. Check your connection and try again.";
/** A call with no answer after this long is given up, so a phone on poor signal isn't left on a spinner. */
const ADMIN_TIMEOUT_MS = 20_000;

const sessionExpired = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(ADMIN_SESSION_EXPIRED));
};

/** The timeout, joined with the caller's own signal when there is one. */
function signalFor(caller?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ADMIN_TIMEOUT_MS);
  if (!caller) return timeout;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([caller, timeout]);
  // Older browsers: follow whichever goes first by hand.
  const both = new AbortController();
  for (const s of [caller, timeout]) {
    if (s.aborted) both.abort(s.reason);
    else s.addEventListener("abort", () => both.abort(s.reason), { once: true });
  }
  return both.signal;
}

/** Firebase codes that mean the sign-in itself is over, not that the network is down. */
const ENDED = new Set(["auth/user-token-expired", "auth/user-disabled", "auth/user-not-found", "auth/invalid-user-token"]);

/** Authenticated fetch for /api/admin/* (same origin as the console). */
export async function adminFetch<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const user = firebaseAuth().currentUser;
  if (!user) throw new AdminApiError(401, "Signed out.");
  let token: string;
  try {
    token = await user.getIdToken();
  } catch (e) {
    // The hourly token refresh needs the network too.
    if (ENDED.has((e as { code?: string })?.code ?? "")) {
      sessionExpired();
      throw new AdminApiError(401, "Your session ended. Sign in again.");
    }
    throw new AdminApiError(0, ADMIN_OFFLINE);
  }
  let res: Response;
  let data: { error?: { message?: string; details?: Record<string, string> | null; code?: string } } | null;
  try {
    res = await fetch(`/api/admin${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: signalFor(init?.signal),
    });
    // Reading the body is still the network: an answer cut off part-way is not an answer.
    data = await res.json().catch((e: unknown) => {
      if (e instanceof SyntaxError) return {};
      throw e;
    });
  } catch (e) {
    if (init?.signal?.aborted) throw e; // the caller stopped it: theirs to handle
    throw new AdminApiError(0, ADMIN_OFFLINE);
  }
  if (!res.ok) {
    if (res.status === 401) sessionExpired();
    throw new AdminApiError(res.status, data?.error?.message ?? "Request failed.", data?.error?.details ?? null, data?.error?.code ?? null);
  }
  return data as T;
}

/**
 * What to show under field `key` of a refused form, or null when that field was not refused.
 * The API names the refused fields in `details`, two ways: a form checked field by field sends the
 * words for each ("Enter a valid 10-digit mobile number."), and a single check sends a code
 * ("required", "duplicate") beside the one message that explains it. The field's own words win;
 * a code falls back to `message`.
 */
export const fieldProblem = (details: Record<string, string> | null | undefined, key: string, message: string | null): string | null => {
  const own = details?.[key];
  if (!own) return null;
  return /\s/.test(own) ? own : message;
};

/**
 * Uploads a listing photo for an owner the team added: straight to storage when it issues upload
 * URLs, else through the admin API.
 */
export async function adminUploadPhoto(ownerId: string, file: File): Promise<UploadedPhoto> {
  const ticket = await adminFetch<UploadTicket>("/field/uploads/presign", { method: "POST", body: { ownerId, contentType: file.type, size: file.size } });
  if (ticket.mode === "direct") {
    const res = await fetch(ticket.uploadUrl, { method: ticket.method, headers: ticket.headers, body: file }).catch(() => null);
    if (!res?.ok) throw new AdminApiError(res?.status ?? 0, "Photo upload failed. Check your connection and try again.");
    return { url: ticket.url, path: ticket.path };
  }
  const user = firebaseAuth().currentUser;
  if (!user) throw new AdminApiError(401, "Signed out.");
  const form = new FormData();
  form.append("file", file);
  form.append("ownerId", ownerId);
  const res = await fetch("/api/admin/field/uploads", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` }, body: form, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AdminApiError(res.status, data?.error?.message ?? "Photo upload failed.");
  return data as UploadedPhoto;
}

/** "just now", "12m ago", "36h ago", "3d ago": whole units, hours until two days have passed. */
export const ago = (ms: number, now = Date.now()) => {
  const m = Math.floor((now - ms) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 2880 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};
/** "5h left", "3d left", "30h overdue", "13d overdue": whole units, days once it is 48 hours either way. */
export const until = (ms: number, now = Date.now()) => {
  const late = ms < now;
  const h = Math.floor(Math.abs(ms - now) / 3_600_000);
  return `${h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`} ${late ? "overdue" : "left"}`;
};

/** "11 Dec 2026" in India time. */
export const dateIN = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
/** "Fri, 11 Dec 2026" in India time: for a day someone has to turn up on. */
export const dayIN = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
/** "202611" → "Nov 2026": the key a month's rent is kept under. */
export const monthName = (key: string) =>
  new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4)) - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
/** "1st", "2nd", "23rd", "28th": a day of the month. */
export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
/** "1 payment", "3 payments"; pass the plural when adding an s is not it. */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const INR = new Intl.NumberFormat("en-IN");
export const rupees = (n: number) => `₹${INR.format(n)}`;
/** A yyyy-mm-dd date input value as 00:00 India time. */
export const istDayStart = (yyyyMmDd: string) => new Date(`${yyyyMmDd}T00:00:00+05:30`).getTime();
/** Epoch ms as a yyyy-mm-dd value for a date input, in India time. */
export const toDateInput = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
