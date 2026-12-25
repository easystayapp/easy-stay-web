/**
 * Claim links: how an owner the team added takes over their listings.
 *
 * The team makes a link on the owner's page and sends it to the owner (WhatsApp). The owner
 * opens it on easystay.in, signs in with any account, confirms the mobile number the team has
 * for them, and the listings move to that account, which becomes an approved owner
 * (`linkFieldOwner`). No one has to find the owner's account by email.
 *
 * What keeps a link safe:
 *  - it is 192 random bits, and only its SHA-256 is stored (`fieldClaims/{hash}`): a copy of
 *    the database gives nobody a working link, and the team sees a link only when it is made;
 *  - it works once, for CLAIM_DAYS, and making a new one or cancelling ends the old one;
 *  - whoever opens it must also type the owner's mobile number: a forwarded link alone is not
 *    enough, and MAX_TRIES wrong numbers end the link.
 */
import { createHash, randomBytes } from "node:crypto";
import { DomainError } from "@/lib/domain/errors";
import { normalizeIndianMobile } from "@/lib/domain/format";
import { propertyName } from "@/lib/domain/rooms";
import { absoluteUrl } from "@/lib/seo";
import type { ClaimPreview, FieldClaimLink } from "@/types/api";
import type { AuthUser } from "../../auth";
import { PATHS, inc, type Repositories } from "../../repositories/types";
import { type FieldOwner, fieldOwnerStore, linkFieldOwner } from "./field";
import { assertActive, audit, requireAdmin } from "./guard";

/** `fieldClaims/{sha256 of the token}`. Times are epoch ms. */
interface ClaimDoc {
  id: string;
  fieldOwnerId: string;
  createdBy: string;
  createdAt: number;
  expiresAt: number;
  /** Set the moment someone claims, before the listings move: the link can never work twice. */
  usedAt: number | null;
  usedBy: string | null;
  /** Cancelled by the team, replaced by a newer link, or ended by wrong numbers. */
  revokedAt: number | null;
  /** Wrong mobile numbers typed so far. */
  tries: number;
}

export const CLAIM_DAYS = 7;
export const MAX_TRIES = 5;
const DAY_MS = 86_400_000;

const claims = (repos: Repositories) => repos.docs<ClaimDoc>(PATHS.fieldClaims);
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
/** A token as we make them; anything else is not looked up. */
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

const statusOf = (c: ClaimDoc | null, now: number): ClaimPreview["status"] =>
  !c || c.revokedAt ? "invalid" : c.usedAt ? "used" : c.expiresAt <= now ? "expired" : "open";

async function openOwner(repos: Repositories, id: string): Promise<FieldOwner> {
  const o = await fieldOwnerStore(repos).get(id);
  if (!o) throw new DomainError("not_found", "This owner isn’t in the list.");
  if (o.linkedUid) throw new DomainError("conflict", "This owner already manages their own listings.");
  return { ...o, listingIds: o.listingIds ?? [] };
}

/** Ends the link that is out for this owner, if any. */
async function endCurrent(repos: Repositories, o: FieldOwner, now: number) {
  if (o.claim?.id) await claims(repos).merge(o.claim.id, { revokedAt: now }).catch(() => {});
}

/** Makes the owner's claim link (ending any earlier one). The link is returned here and never again. */
export async function createClaimLink(repos: Repositories, auth: AuthUser, ownerId: string): Promise<FieldClaimLink> {
  await requireAdmin(repos, auth);
  const o = await openOwner(repos, ownerId);
  if ((await repos.properties.listByOwner(o.id)).length === 0) {
    throw new DomainError("conflict", "Add a property for this owner first: the link hands over their listings.");
  }
  const now = Date.now();
  await endCurrent(repos, o, now);
  const token = randomBytes(24).toString("base64url");
  const id = hashOf(token);
  const expiresAt = now + CLAIM_DAYS * DAY_MS;
  await claims(repos).set(id, { fieldOwnerId: o.id, createdBy: auth.uid, createdAt: now, expiresAt, usedAt: null, usedBy: null, revokedAt: null, tries: 0 });
  await fieldOwnerStore(repos).merge(o.id, { claim: { id, createdAt: now, expiresAt }, updatedAt: now });
  await audit(repos, { actorId: auth.uid, action: "field_owner.claim_link", targetType: "fieldOwner", targetId: o.id, before: null, after: { expiresAt } });
  return { url: absoluteUrl(`/claim/${token}`), expiresAt };
}

/** Cancels the link that is out: it stops working at once. */
export async function cancelClaimLink(repos: Repositories, auth: AuthUser, ownerId: string): Promise<{ ok: true }> {
  await requireAdmin(repos, auth);
  const o = await openOwner(repos, ownerId);
  const now = Date.now();
  await endCurrent(repos, o, now);
  await fieldOwnerStore(repos).merge(o.id, { claim: null, updatedAt: now });
  await audit(repos, { actorId: auth.uid, action: "field_owner.claim_cancel", targetType: "fieldOwner", targetId: o.id, before: null, after: null });
  return { ok: true };
}

async function find(repos: Repositories, token: string): Promise<ClaimDoc | null> {
  return typeof token === "string" && TOKEN_RE.test(token) ? claims(repos).get(hashOf(token)) : null;
}

const CLOSED: Omit<ClaimPreview, "status"> = { ownerName: null, phoneHint: null, listings: [], expiresAt: null };

/**
 * What the claim page shows to whoever holds the link, signed in or not: the owner's first
 * name, the listings (already public) and the last two digits of the number to confirm.
 */
export async function claimPreview(repos: Repositories, token: string): Promise<ClaimPreview> {
  const c = await find(repos, token);
  const status = statusOf(c, Date.now());
  const o = c && status === "open" ? await fieldOwnerStore(repos).get(c.fieldOwnerId) : null;
  if (!c || !o) return { status: status === "open" ? "invalid" : status, ...CLOSED };
  if (o.linkedUid) return { status: "used", ...CLOSED };
  const listings = await repos.properties.listByOwner(o.id);
  return {
    status: "open",
    ownerName: o.name.trim().split(/\s+/)[0] ?? null,
    phoneHint: o.phone.slice(-2),
    listings: listings
      .filter((p) => p.status !== "draft")
      .map((p) => ({ id: p.id, title: propertyName(p), locality: p.location.locality, city: p.location.city, coverUrl: p.adminBlocked ? null : (p.photos[0]?.url ?? null) })),
    expiresAt: c.expiresAt,
  };
}

const GONE: Record<Exclude<ClaimPreview["status"], "open">, string> = {
  invalid: "This link doesn’t work. Ask EasyStay for a new one.",
  used: "This link was already used. Sign in with the account that used it, or ask EasyStay for help.",
  expired: "This link has expired. Ask EasyStay for a new one.",
};

/**
 * The signed-in person takes over the listings. Body: { phone } (the owner's mobile number,
 * as the team has it). Their account becomes an approved owner with the listings in it.
 */
export async function claimListings(repos: Repositories, auth: AuthUser, token: string, body: { phone?: unknown }) {
  await assertActive(repos, auth);
  const c = await find(repos, token);
  const now = Date.now();
  const status = statusOf(c, now);
  if (!c || status !== "open") throw new DomainError(status === "used" ? "conflict" : "not_found", GONE[status === "open" ? "invalid" : status]);
  const o = await fieldOwnerStore(repos).get(c.fieldOwnerId);
  if (!o) throw new DomainError("not_found", GONE.invalid);
  if (o.linkedUid) throw new DomainError("conflict", GONE.used);

  const phone = typeof body.phone === "string" ? normalizeIndianMobile(body.phone) : null;
  if (!phone) throw new DomainError("invalid_input", "Enter your 10-digit mobile number.", { phone: "invalid" });
  if (phone !== o.phone && phone !== o.whatsapp) {
    const left = MAX_TRIES - (c.tries + 1);
    await claims(repos).merge(c.id, { tries: inc(1), ...(left <= 0 ? { revokedAt: now } : {}) });
    if (left <= 0) await fieldOwnerStore(repos).merge(o.id, { claim: null });
    throw new DomainError(
      "invalid_input",
      left <= 0
        ? "That isn’t the number we have, and this link has stopped working. Ask EasyStay for a new one."
        : `That isn’t the mobile number we have for these listings. ${left} ${left === 1 ? "try" : "tries"} left.`,
      { phone: "mismatch" },
    );
  }

  // Taken in one transaction, so two people (or two taps) can never both get through.
  const taken = await claims(repos).update<boolean>(c.id, (cur) => {
    if (!cur || statusOf(cur, now) !== "open") return { result: false };
    const { id: _id, ...rest } = cur;
    void _id;
    return { next: { ...rest, usedAt: now, usedBy: auth.uid }, result: true };
  });
  if (!taken) throw new DomainError("conflict", GONE.used);
  try {
    const done = await linkFieldOwner(repos, auth, { ...o, listingIds: o.listingIds ?? [] }, auth.uid, { actorId: auth.uid, action: "field_owner.claim" });
    return { ok: true as const, listings: done.listings };
  } catch (e) {
    // Nothing moved (a blocked account, say): the link is theirs to use again.
    await claims(repos).merge(c.id, { usedAt: null, usedBy: null }).catch(() => {});
    throw e;
  }
}
