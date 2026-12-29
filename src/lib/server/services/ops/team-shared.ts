/**
 * Raw-document helpers for the admin team screens. These screens read and write
 * the app's own collections (users, properties, planRequests, reports) with
 * exactly the field names the app and the Worker use (admin guide §3).
 */
import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import { DomainError } from "@/lib/domain/errors";
import type { AdminListingRow, AdminOwnerRequest, AdminPlan, AdminUserRow } from "@/types/api";
import type { Repositories } from "../../repositories/types";

export type Raw = { id: string } & Record<string, unknown>;

export const usersRaw = (repos: Repositories) => repos.docs<Raw>("users");
export const propertiesRaw = (repos: Repositories) => repos.docs<Raw>("properties");

/** The cities a listing may be in, for `assertPropertyInput`: one rule with the owner's own form. */
export { offeredCities } from "../properties";

/** A copy of a document without the named fields. */
export function without<T extends object, K extends keyof T>(doc: T, ...keys: K[]): Omit<T, K> {
  const rest: Partial<T> = { ...doc };
  for (const k of keys) delete rest[k];
  return rest as Omit<T, K>;
}

/** The document without its id, ready to write back whole inside a transaction. */
export const withoutId = (doc: Raw) => without(doc, "id");

/** Epoch ms from a number or a Firestore Timestamp. */
export function ms(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && "toMillis" in v && typeof (v as { toMillis: unknown }).toMillis === "function")
    return (v as { toMillis: () => number }).toMillis();
  return null;
}
export const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** Trimmed text up to `max` characters, or "" when missing. */
export const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * An id the caller sent that goes into a document path. Every id EasyStay makes is letters,
 * digits, "_" and "-"; anything else (a "/" would name some other document) is refused.
 */
export const isDocId = (v: unknown): v is string => typeof v === "string" && DOC_ID.test(v);

export function docId(v: unknown, message = "That id isn’t valid."): string {
  if (!isDocId(v)) throw new DomainError("invalid_input", message);
  return v;
}

/** `xs` in runs of `n`: a batched write holds at most 500 operations. */
export const chunked = <T>(xs: T[], n = 400): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export function planOf(u: Raw | null): AdminPlan | null {
  const p = u?.plan as Record<string, unknown> | undefined;
  const until = ms(p?.activeUntil);
  return p && typeof p.tier === "string" && until !== null ? { tier: p.tier, activeUntil: until } : null;
}

export function userRow(u: Raw): AdminUserRow {
  return {
    id: u.id,
    name: str(u.name) ?? "",
    email: str(u.email),
    phone: str(u.phone),
    role: str(u.role),
    trialEndsAt: ms(u.trialEndsAt),
    plan: planOf(u),
    superAdmin: u.superAdmin === true,
  };
}

/** Owners write their request from the app, so only an http(s) link may reach an admin's href. */
export function webLink(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function ownerRequestRow(u: Raw): AdminOwnerRequest {
  const r = (u.ownerRequest ?? {}) as Record<string, unknown>;
  return {
    uid: u.id,
    name: str(r.name) ?? str(u.name) ?? "",
    phone: str(r.phone),
    address: str(r.address) ?? "",
    mapLink: webLink(r.mapLink),
    accountName: str(u.name) ?? "",
    email: str(u.email),
    requestedAt: ms(u.ownerRequestedAt),
    photoUrl: httpsUrl(u.photoUrl),
  };
}

/**
 * A listing photo as the public site shows it: a web link (R2, or the Worker's
 * /files/ link, which is plain http in local dev) or a path on this site. Any
 * other scheme, and protocol-relative "//host" links, are dropped.
 */
function listingPhoto(v: unknown): string | null {
  const s = str(v)?.trim();
  if (!s) return null;
  if (s.startsWith("/")) return s.startsWith("//") ? null : s;
  return webLink(s);
}

/** A profile photo from Google or Apple: https only, since it lands in an <img src>. */
function httpsUrl(v: unknown): string | null {
  const link = webLink(v);
  return link?.startsWith("https:") ? link : null;
}

/** When a stored listing ends; null for one that stays until it is taken off. */
const endOf = (v: unknown) => {
  const end = ms(v);
  return end !== null && end < NO_EXPIRY_MS ? end : null;
};

export function listingRow(p: Raw): AdminListingRow {
  return {
    id: p.id,
    name: str(p.name) ?? "Untitled listing",
    city: str(p.city) ?? "",
    locality: str(p.locality) ?? "",
    status: str(p.status) ?? "",
    rent: typeof p.rent === "number" ? p.rent : null,
    ownerId: str(p.ownerId) ?? "",
    adminBlocked: p.adminBlocked === true,
    adminBlockReason: str(p.adminBlockReason),
    publishedAt: ms(p.publishedAt),
    expiresAt: endOf(p.expiresAt),
    photo: listingPhoto(Array.isArray(p.photoUrls) ? p.photoUrls[0] : null),
  };
}

export const newestFirst =
  <T>(key: (x: T) => number | null) =>
  (a: T, b: T) =>
    (key(b) ?? 0) - (key(a) ?? 0);

/**
 * What must come with giving a listing the "Verified by EasyStay" tick: how the place was
 * confirmed (a visit, a call with the owner), up to 300 characters. It is kept on the audit entry.
 * `field` is the body's name for it, so the form can mark the right box.
 */
export function tickNote(raw: unknown, field = "note"): string {
  const note = typeof raw === "string" ? raw.trim().slice(0, 300) : "";
  if (!note) throw new DomainError("invalid_input", "Say how this place was confirmed (a visit, a call with the owner) before giving it the tick.", { [field]: "required" });
  return note;
}
