/**
 * Who may list. Shared with the EasyStay app: a person is an owner only when
 * EasyStay has set `role` to "owner" or "admin" AND they have owner settings.
 * Anyone else with owner settings is waiting for verification.
 */
import { DomainError } from "./errors";
import { normalizeIndianMobile } from "./format";
import { USER_ROLES, type GeoPoint, type OwnerRequest, type User, type UserRole } from "./types";

/** Stored roles are compared trimmed and lower-case, as the shared rules do. */
export function parseRole(v: unknown): UserRole | null {
  const r = typeof v === "string" ? v.trim().toLowerCase() : "";
  return (USER_ROLES as readonly string[]).includes(r) ? (r as UserRole) : null;
}

export const isApprovedRole = (r: UserRole | null) => r === "owner" || r === "admin";

/**
 * - `none`: never asked (or asked without owner settings), show the request form.
 *   Owner settings with no role count here too: they were written before the request
 *   flow existed (before f19a7a4), so no request is waiting and the admin queue can't see one.
 * - `pending`: asked (role "pending"), waiting in the admin queue for EasyStay to verify
 * - `approved`: verified; may list while owner tools are on
 * - `blocked`: stopped by EasyStay
 */
export type OwnerStatus = "none" | "pending" | "approved" | "blocked";

export function ownerStatus(u: Pick<User, "role" | "owner">): OwnerStatus {
  if (u.role === "blocked") return "blocked";
  if (!u.owner) return "none";
  if (isApprovedRole(u.role)) return "approved";
  return u.role === "pending" ? "pending" : "none";
}

/** May create and manage listings right now. */
export const canList = (u: Pick<User, "role" | "owner">) => ownerStatus(u) === "approved" && !!u.owner?.enabled;

/**
 * Role to save with a new owner request: "pending" for people with no role
 * yet, otherwise unchanged. Never touches an approved, pending or blocked role.
 */
export const roleAfterRequest = (current: UserRole | null): UserRole => current ?? "pending";

export const OWNER_REQUEST_LIMITS = { name: 2, address: 10 } as const;

/** Validates the owner request form: name ≥ 2, a 10-digit mobile, address ≥ 10. */
export function assertOwnerRequest(body: unknown): OwnerRequest {
  const r = (body ?? {}) as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 60) : "";
  const address = typeof r.address === "string" ? r.address.trim().slice(0, 300) : "";
  const phone = typeof r.phone === "string" ? normalizeIndianMobile(r.phone) : null;
  const g = r.geo as GeoPoint | null | undefined;
  const geo =
    g && Number.isFinite(g.lat) && Number.isFinite(g.lng) && Math.abs(g.lat) <= 90 && Math.abs(g.lng) <= 180
      ? { lat: Number(g.lat), lng: Number(g.lng) }
      : null;

  const errors: Record<string, string> = {};
  if (name.length < OWNER_REQUEST_LIMITS.name) errors.name = "Enter your name.";
  if (!phone) errors.phone = "Enter a valid 10-digit mobile number.";
  if (address.length < OWNER_REQUEST_LIMITS.address) errors.address = "Enter the full property address.";
  const first = Object.values(errors)[0];
  if (first) throw new DomainError("invalid_input", first, errors);
  return { name, phone: phone!, address, geo };
}

/** Google Maps link EasyStay opens when checking a request (null without a pin). */
export const mapLink = (geo: GeoPoint | null) =>
  geo ? `https://www.google.com/maps/search/?api=1&query=${geo.lat},${geo.lng}` : null;
