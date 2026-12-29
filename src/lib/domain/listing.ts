/**
 * Listing lifecycle rules. A listing stays live until its owner pauses it or marks it rented
 * (`expiresAt` null). One posted from the Android app can still have an end date: its owner gets
 * reminders before it and can repost in one tap, keeping views and ratings (no duplicate listing).
 */
import { REMINDER_DAYS_BEFORE } from "./catalog";
import { DomainError } from "./errors";
import { DAY_MS } from "./time";
import type { ListingStatus, Property } from "./types";

type Lifecycle = Pick<Property, "status" | "expiresAt" | "publishedAt" | "availabilityConfirmedAt">;

export function effectiveStatus(p: Pick<Property, "status" | "expiresAt">, now = new Date()): ListingStatus {
  if (p.status === "active" && p.expiresAt && p.expiresAt.getTime() <= now.getTime()) return "expired";
  return p.status;
}

/** Live, not expired and not blocked by EasyStay (guide §3). */
export function isPubliclyVisible(p: Pick<Property, "status" | "expiresAt" | "adminBlocked">, now = new Date()): boolean {
  return !p.adminBlocked && effectiveStatus(p, now) === "active";
}

/** Featured while `featuredUntil` is in the future (guide §6). Never overrides visibility. */
export function isFeatured(p: Pick<Property, "featuredUntil">, now = new Date()): boolean {
  return !!p.featuredUntil && p.featuredUntil.getTime() > now.getTime();
}

/** Whole days left before expiry (rounded up), or null when not live or without an end date. */
export function daysLeft(p: Pick<Property, "status" | "expiresAt">, now = new Date()): number | null {
  if (effectiveStatus(p, now) !== "active" || !p.expiresAt) return null;
  return Math.max(0, Math.ceil((p.expiresAt.getTime() - now.getTime()) / DAY_MS));
}

/** Most recent sign of life from the owner, for the "Updated X days ago" label. */
export function freshAt(p: Pick<Property, "updatedAt" | "publishedAt" | "availabilityConfirmedAt">): Date | null {
  const times = [p.updatedAt, p.publishedAt, p.availabilityConfirmedAt].filter((d): d is Date => !!d).map((d) => d.getTime());
  return times.length ? new Date(Math.max(...times)) : null;
}

/** The dates of a listing put online now: from now, with no end. */
export function newListingWindow(now = new Date()) {
  return { publishedAt: now, expiresAt: null };
}

export const LISTING_ACTIONS = [
  "publish",
  "pause",
  "resume",
  "mark_rented",
  "repost",
  "confirm_available",
] as const;
export type ListingAction = (typeof LISTING_ACTIONS)[number];

/** Returns the field changes for an owner action, or throws if not allowed. */
export function applyListingAction(p: Lifecycle, action: ListingAction, now = new Date()): Partial<Property> {
  const status = effectiveStatus(p, now);
  const deny = (msg: string): never => {
    throw new DomainError("conflict", msg);
  };
  switch (action) {
    case "publish":
      if (status !== "draft") deny("Only drafts can be published.");
      return { status: "active", ...newListingWindow(now), availabilityConfirmedAt: null };
    case "pause":
      if (status !== "active") deny("Only live listings can be paused.");
      return { status: "paused" };
    case "resume":
      if (status !== "paused") deny("This listing is not paused.");
      // An end date it still had goes too, so one that passed while it was paused doesn't keep it offline.
      return { status: "active", expiresAt: null };
    case "mark_rented":
      if (!["active", "paused", "expired"].includes(status)) deny("This listing can't be marked as rented.");
      return { status: "rented" };
    case "repost":
      if (!["expired", "rented"].includes(status)) deny("Only expired or rented listings can be reposted.");
      return { status: "active", ...newListingWindow(now), availabilityConfirmedAt: null };
    case "confirm_available":
      if (status !== "active") deny("Only live listings can be confirmed.");
      return { availabilityConfirmedAt: now };
  }
}

/* ---------------------------------------------------------- reminders */

export type ReminderKind = "expiring" | "expires_tomorrow" | "expired";

export interface ListingReminder {
  id: string;
  kind: ReminderKind;
  propertyId: string;
  /** When the reminder became due. */
  at: Date;
  daysLeft: number;
}

/**
 * Reminders are derived from listing state rather than stored, so they are
 * always consistent and need no scheduler. A reminder is due once its time
 * has passed; "still available" answers dismiss the pre-expiry ones.
 */
export function listingReminders(
  p: Pick<Property, "id" | "status" | "expiresAt" | "availabilityConfirmedAt">,
  now = new Date(),
): ListingReminder[] {
  if (!p.expiresAt) return [];
  const status = effectiveStatus(p, now);
  if (status !== "active" && status !== "expired") return [];

  const out: ListingReminder[] = [];
  const exp = p.expiresAt.getTime();
  const confirmed = p.availabilityConfirmedAt?.getTime() ?? 0;
  for (const before of REMINDER_DAYS_BEFORE) {
    const at = exp - before * DAY_MS;
    if (now.getTime() < at) continue;
    if (confirmed >= at && status === "active") continue;
    out.push({
      id: `${p.id}:${before}`,
      kind: before === 1 ? "expires_tomorrow" : "expiring",
      propertyId: p.id,
      at: new Date(at),
      daysLeft: before,
    });
  }
  if (status === "expired") {
    out.push({ id: `${p.id}:expired`, kind: "expired", propertyId: p.id, at: new Date(exp), daysLeft: 0 });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}
