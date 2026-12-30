import type { Me, OwnerSettingsUpdate, ProfileUpdate } from "@/types/api";
import { DomainError } from "@/lib/domain/errors";
import { normalizeIndianMobile } from "@/lib/domain/format";
import { effectiveStatus } from "@/lib/domain/listing";
import { assertOwnerRequest, ownerStatus } from "@/lib/domain/owner";
import { CONTACT_METHODS, type OwnerSettings, type User } from "@/lib/domain/types";
import { hasSignIn, type AuthUser } from "../auth";
import type { Repositories } from "../repositories";
import { sendEvent, sendListingEvent } from "./events";
import { toMe } from "./mappers";
import { assertActive } from "./ops/guard";
import { VISIT_SLOT_OPTIONS, visitSlotsIn } from "@/lib/manage/models";

/** Accounts already ensured in this process, to skip repeat reads. */
const synced = new Set<string>();

/**
 * Creates the account on first sign-in. Never for a deleted one: a tab left open would bring its
 * profile back, beside the one the same person gets on signing in again.
 */
export async function ensureUser(repos: Repositories, auth: AuthUser): Promise<void> {
  const key = auth.uid;
  if (synced.has(key)) return;
  if (!(await repos.users.get(auth.uid)) && !(await hasSignIn(auth.uid))) {
    throw new DomainError("unauthenticated", "This account was deleted. Please log in again.");
  }
  const now = new Date();
  await repos.users.createIfMissing({
    id: auth.uid,
    displayName: auth.name?.trim() || "",
    email: auth.email,
    phone: null,
    photoUrl: auth.picture,
    role: null,
    ownerRequest: null,
    ownerRequestedAt: null,
    owner: null,
    createdAt: now,
    updatedAt: now,
  });
  synced.add(key);
}

export async function getUser(repos: Repositories, auth: AuthUser): Promise<User> {
  const user = await repos.users.get(auth.uid);
  if (!user) throw new DomainError("unauthenticated", "Please log in again.");
  return user;
}

/**
 * Listing tools need a role EasyStay approved ("owner" or "admin") and owner
 * tools turned on. The shared database rules require the same of the app.
 */
export async function requireOwner(repos: Repositories, auth: AuthUser): Promise<User & { owner: OwnerSettings }> {
  const user = await getUser(repos, auth);
  switch (ownerStatus(user)) {
    case "blocked":
      throw new DomainError("forbidden", "Your owner account has been stopped by EasyStay. Contact support to know more.");
    case "pending":
      throw new DomainError("forbidden", "Your owner account is waiting for verification. You can list once EasyStay approves it.");
    case "none":
      throw new DomainError("forbidden", "Ask to become an owner to list properties.");
  }
  if (!user.owner?.enabled) throw new DomainError("forbidden", "Turn on owner tools to manage listings.");
  return user as User & { owner: OwnerSettings };
}

export async function getMe(repos: Repositories, auth: AuthUser): Promise<Me> {
  const [user, saved] = await Promise.all([getUser(repos, auth), repos.saved.listByUser(auth.uid)]);
  return toMe(user, saved.length);
}

export async function updateProfile(repos: Repositories, auth: AuthUser, body: ProfileUpdate): Promise<Me> {
  const name = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 60) : undefined;
  if (name !== undefined) {
    if (name.length < 2) throw new DomainError("invalid_input", "Enter your name.", { displayName: "required" });
    await repos.users.update(auth.uid, { displayName: name, updatedAt: new Date() });
  }
  return getMe(repos, auth);
}

function contactNumber(value: unknown): string {
  const n = typeof value === "string" ? normalizeIndianMobile(value) : null;
  if (!n) throw new DomainError("invalid_input", "Enter a valid 10-digit mobile number.", { contactPhone: "invalid" });
  return n;
}

/**
 * Keeps the contact on every listing in step with the owner's number and
 * contact method (`properties/{id}/private/contact` is what seekers read).
 */
async function syncListingContacts(repos: Repositories, uid: string, owner: OwnerSettings) {
  const listings = await repos.properties.listByOwner(uid);
  await Promise.all(
    listings
      .filter((p) => p.contact.phone !== owner.contactPhone || p.contact.method !== owner.contactMethod)
      .map((p) =>
        repos.properties.update(p.id, { contact: { ...p.contact, phone: owner.contactPhone, method: owner.contactMethod } }),
      ),
  );
}

/** Copies the owner's visit times onto every listing (seekers can only book a time the listing offers). */
async function syncListingVisitSlots(repos: Repositories, uid: string, slots: string[]) {
  const listings = await repos.properties.listByOwner(uid);
  const same = (a: string[] = []) => a.length === slots.length && a.every((s, i) => s === slots[i]);
  await Promise.all(listings.filter((p) => !same(p.visitSlots)).map((p) => repos.properties.update(p.id, { visitSlots: slots })));
}

/**
 * Asks to become an owner with name, mobile and property address. EasyStay
 * calls to verify and then sets the role in the Firebase console. The same
 * form edits the details while waiting, and turns owner tools back on for
 * approved owners who switched them off. Never changes an existing role.
 */
export async function requestOwnerAccess(repos: Repositories, auth: AuthUser, body: unknown): Promise<Me> {
  await assertActive(repos, auth);
  const user = await getUser(repos, auth);
  if (user.role === "blocked") {
    // Also someone EasyStay stopped asking who was never an owner, so not "your owner account".
    throw new DomainError("forbidden", "EasyStay can’t take owner requests from this account. Contact support to know more.");
  }
  const request = assertOwnerRequest(body);
  const now = new Date();
  const owner: OwnerSettings = {
    contactMethod: "both",
    whatsappPhone: null,
    greeting: null,
    notify: { expiryReminders: true, newRating: true, weeklySummary: false },
    ...user.owner,
    visitSlots: user.owner?.visitSlots ?? [],
    enabled: true,
    enabledAt: user.owner?.enabledAt ?? now,
    contactPhone: request.phone,
  };
  if (owner.whatsappPhone === request.phone) owner.whatsappPhone = null;

  const role = await repos.users.saveOwnerRequest(auth.uid, { request, owner, at: now });
  // Keep a name that is already saved: people edit it in the app.
  if (!user.displayName.trim()) await repos.users.update(auth.uid, { displayName: request.name, updatedAt: now });
  if (user.owner && user.owner.contactPhone !== owner.contactPhone) await syncListingContacts(repos, auth.uid, owner);
  // The Worker tells the EasyStay admins (it only notifies while approvalNotice is "waiting").
  if (role === "pending") sendEvent(auth, { type: "owner_request" });
  return getMe(repos, auth);
}

/** Turning owner tools off pauses every live listing (they can be resumed later). */
export async function disableOwnerTools(repos: Repositories, auth: AuthUser): Promise<Me> {
  const user = await getUser(repos, auth);
  if (!user.owner) return getMe(repos, auth);
  const now = new Date();
  const listings = await repos.properties.listByOwner(auth.uid);
  // Listings of rooms managed in the app follow the room, not owner tools.
  const live = listings.filter((p) => !p.unitId && effectiveStatus(p, now) === "active");
  await Promise.all(live.map((p) => repos.properties.update(p.id, { status: "paused", updatedAt: now })));
  await Promise.all(live.map((p) => sendListingEvent(repos, auth, p)));
  await repos.users.update(auth.uid, { owner: { ...user.owner, enabled: false }, updatedAt: now });
  return getMe(repos, auth);
}

export async function updateOwnerSettings(
  repos: Repositories,
  auth: AuthUser,
  body: OwnerSettingsUpdate,
): Promise<Me> {
  const user = await requireOwner(repos, auth);
  const next: OwnerSettings = { ...user.owner, notify: { ...user.owner.notify } };

  if (body.visitSlots !== undefined) {
    if (!Array.isArray(body.visitSlots) || body.visitSlots.some((s) => !(VISIT_SLOT_OPTIONS as readonly string[]).includes(s))) {
      throw new DomainError("invalid_input", "Choose visit times from the list.", { visitSlots: "invalid" });
    }
    next.visitSlots = visitSlotsIn(body.visitSlots);
  }

  if (body.contactPhone !== undefined) next.contactPhone = contactNumber(body.contactPhone);

  if (body.whatsappPhone !== undefined) {
    if (body.whatsappPhone === null || body.whatsappPhone === "") next.whatsappPhone = null;
    else {
      const n = normalizeIndianMobile(body.whatsappPhone);
      if (!n) throw new DomainError("invalid_input", "Enter a valid WhatsApp number.", { whatsappPhone: "invalid" });
      next.whatsappPhone = n === next.contactPhone ? null : n;
    }
  }
  if (body.contactMethod !== undefined) {
    if (!CONTACT_METHODS.includes(body.contactMethod)) throw new DomainError("invalid_input", "Choose a contact method.");
    next.contactMethod = body.contactMethod;
  }
  if (body.greeting !== undefined) {
    const g = (body.greeting ?? "").trim().slice(0, 500);
    next.greeting = g || null;
  }
  if (body.notify) {
    for (const k of ["expiryReminders", "newRating", "weeklySummary"] as const) {
      if (typeof body.notify[k] === "boolean") next.notify[k] = body.notify[k]!;
    }
  }
  await repos.users.update(auth.uid, { owner: next, phone: next.contactPhone, updatedAt: new Date() });
  if (next.contactPhone !== user.owner.contactPhone || next.contactMethod !== user.owner.contactMethod) {
    await syncListingContacts(repos, auth.uid, next);
  }
  if (body.visitSlots !== undefined) await syncListingVisitSlots(repos, auth.uid, next.visitSlots);
  return getMe(repos, auth);
}
