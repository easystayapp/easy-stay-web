/**
 * Properties the EasyStay team adds for owners it reaches by phone or on a visit.
 *
 * Such an owner has no account yet, so the team keeps them in `fieldOwners` (server-only: the
 * shared rules deny it to every client) and their listings are ordinary `properties` whose
 * `ownerId` is that record's id. Seekers see and contact them like any other listing: the number
 * they get is the one on the listing's private contact.
 *
 * When the owner later signs in to EasyStay, `handoverFieldOwner` moves the listings to their own
 * account and makes them an owner, so nothing has to be entered again.
 */
import { randomUUID } from "node:crypto";
import { DomainError } from "@/lib/domain/errors";
import { normalizeIndianMobile } from "@/lib/domain/format";
import { applyListingAction, daysLeft, effectiveStatus, newListingWindow, type ListingAction } from "@/lib/domain/listing";
import { isApprovedRole } from "@/lib/domain/owner";
import type { PropertySafety } from "@/lib/domain/ops";
import { emptySummary } from "@/lib/domain/rating";
import { parseDayKey } from "@/lib/domain/time";
import type { OwnerSettings, Property, UserRole } from "@/lib/domain/types";
import { assertPropertyInput, type PropertyInput } from "@/lib/domain/validation";
import type { FieldDashboard, FieldListingDetail, FieldListingRow, FieldOwnerDetail, FieldOwnerRow, UploadTicket, UploadedPhoto } from "@/types/api";
import type { AuthUser } from "../../auth";
import { expireTags, TAGS } from "../../cache";
import { getFileStorage } from "../../repositories";
import { PATHS, type Repositories } from "../../repositories/types";
import { sendListingEvent } from "../events";
import { blockReason, toEditable } from "../mappers";
import { ensureSlug, roomSlugs, withSlugs } from "../slugs";
import { checkFile, deleteMedia, ownerPrefix, verifyPhotos } from "../media";
import { accountByEmail } from "./admin-team";
import { audit, auditOp, freshMeta, requireAdmin } from "./guard";
import { fieldBuildingRows, transferFieldBuildings } from "./field-buildings";
import { isDocId, offeredCities, text, tickNote, usersRaw, withoutId } from "./team-shared";

/** `fieldOwners/{id}` as stored. Times are epoch ms. */
export interface FieldOwner {
  id: string;
  name: string;
  /** E.164: the number seekers call. */
  phone: string;
  whatsapp: string | null;
  email: string | null;
  address: string;
  note: string;
  /** Every listing added for this owner, kept after handover so the team still sees its work. */
  listingIds: string[];
  /** Properties with rooms added for this owner (`buildings/{id}`), kept after handover too. */
  buildingIds?: string[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  linkedUid: string | null;
  linkedAt: number | null;
  linkedBy: string | null;
  /** The claim link that is out now (see field-claims.ts): its record id and when it stops working. */
  claim?: { id: string; createdAt: number; expiresAt: number } | null;
  /**
   * A handover under way: the account it goes to and what that account was before it began, so
   * running it again after a failure finishes it the same way. Cleared once the owner is linked.
   */
  handover?: { uid: string; role: UserRole | null; hadSettings: boolean; at: number } | null;
}

/** Ids start with this, so one is never mistaken for an account's uid. */
export const FIELD_OWNER_PREFIX = "fo_";
export const isFieldOwnerId = (id: string) => id.startsWith(FIELD_OWNER_PREFIX);

export const fieldOwnerStore = (repos: Repositories) => repos.docs<FieldOwner>(PATHS.fieldOwners);
const store = fieldOwnerStore;
const safetyStore = (repos: Repositories) => repos.docs<PropertySafety>(PATHS.safety);

/** What the team may do to a listing it added. Publishing is part of adding: there are no drafts here. */
const TEAM_ACTIONS: readonly ListingAction[] = ["pause", "resume", "mark_rented", "repost", "confirm_available"];
const REVIVING: readonly ListingAction[] = ["resume", "repost"];

/* ------------------------------------------------------------------ owners */

function ownerFields(body: Record<string, unknown>) {
  const errors: Record<string, string> = {};
  const name = text(body.name, 60);
  const phone = typeof body.phone === "string" ? normalizeIndianMobile(body.phone) : null;
  const rawWhatsapp = text(body.whatsapp, 20);
  const whatsapp = rawWhatsapp ? normalizeIndianMobile(rawWhatsapp) : null;
  const email = text(body.email, 120).toLowerCase();
  if (name.length < 2) errors.name = "Enter the owner’s name.";
  if (!phone) errors.phone = "Enter a valid 10-digit mobile number.";
  if (rawWhatsapp && !whatsapp) errors.whatsapp = "Enter a valid 10-digit WhatsApp number.";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "That email doesn’t look right.";
  const first = Object.values(errors)[0];
  if (first) throw new DomainError("invalid_input", first, errors);
  return {
    name,
    phone: phone!,
    whatsapp: whatsapp === phone ? null : whatsapp,
    email: email || null,
    address: text(body.address, 300),
    note: text(body.note, 500),
  };
}

export function ownerRow(o: FieldOwner, listings: Property[], now: Date): FieldOwnerRow {
  return {
    id: o.id,
    name: o.name,
    phone: o.phone,
    whatsapp: o.whatsapp ?? null,
    email: o.email ?? null,
    address: o.address ?? "",
    note: o.note ?? "",
    createdAt: o.createdAt,
    listings: listings.length,
    liveListings: listings.filter((p) => effectiveStatus(p, now) === "active" && !p.adminBlocked).length,
    linkedUid: o.linkedUid ?? null,
    linkedAt: o.linkedAt ?? null,
    claim: !o.linkedUid && o.claim && o.claim.expiresAt > now.getTime() ? { createdAt: o.claim.createdAt, expiresAt: o.claim.expiresAt } : null,
  };
}

export function listingRow(p: Property, o: FieldOwner, verified: boolean, now: Date): FieldListingRow {
  return {
    id: p.id,
    slug: p.slug ?? null,
    fieldOwnerId: o.id,
    ownerName: o.name,
    title: p.title,
    type: p.type,
    sharing: p.sharing,
    locality: p.location.locality,
    city: p.location.city,
    rent: p.rent,
    availableFor: p.availableFor,
    furnishing: p.furnishing,
    food: p.food,
    amenities: p.amenities,
    status: effectiveStatus(p, now),
    daysLeft: daysLeft(p, now),
    expiresAt: p.expiresAt ? p.expiresAt.toISOString() : null,
    coverUrl: p.photos[0]?.url ?? null,
    viewCount: p.viewCount,
    verified,
    handedOver: p.ownerId !== o.id,
    adminBlockReason: blockReason(p),
  };
}

export async function loadOwner(repos: Repositories, id: string): Promise<FieldOwner> {
  const o = isFieldOwnerId(id) ? await store(repos).get(id) : null;
  if (!o) throw new DomainError("not_found", "That owner isn’t in the list.");
  return { ...o, listingIds: Array.isArray(o.listingIds) ? o.listingIds : [] };
}

/** An owner the team may still change: after handover the account is the owner’s own. */
export async function loadOpenOwner(repos: Repositories, id: string): Promise<FieldOwner> {
  const o = await loadOwner(repos, id);
  if (o.linkedUid) throw new DomainError("conflict", "This owner now manages their own listings. Changes are theirs to make.");
  return o;
}

export async function verifiedIds(repos: Repositories, ids: string[]): Promise<Set<string>> {
  const rows = ids.length ? await safetyStore(repos).getMany(ids) : [];
  return new Set(rows.filter((s) => s.verified === true).map((s) => s.id));
}

/** The listings of each owner, from one batched read. Deleted ones drop out. */
export async function listingsOf(repos: Repositories, owners: FieldOwner[]): Promise<Map<string, Property[]>> {
  const ids = owners.flatMap((o) => o.listingIds ?? []);
  // Each with its website link name: the team copies the link and prints it on boards.
  const byId = new Map((ids.length ? await withSlugs(repos, await repos.properties.getMany(ids)) : []).map((p) => [p.id, p]));
  return new Map(owners.map((o) => [o.id, (o.listingIds ?? []).map((id) => byId.get(id)).filter((p): p is Property => !!p)]));
}

export async function fieldDashboard(repos: Repositories, auth: AuthUser): Promise<FieldDashboard> {
  await requireAdmin(repos, auth);
  const now = new Date();
  const owners = (await store(repos).query({ orderBy: ["createdAt", "desc"], limit: 500 })).map((o) => ({ ...o, listingIds: o.listingIds ?? [] }));
  const mine = await listingsOf(repos, owners);
  const verified = await verifiedIds(repos, [...mine.values()].flat().map((p) => p.id));
  const listings = owners
    // A room of a property is shown under its property, not as a listing of its own.
    .flatMap((o) => (mine.get(o.id) ?? []).filter((p) => !p.unitId).map((p) => ({ row: listingRow(p, o, verified.has(p.id), now), at: p.createdAt.getTime() })))
    .sort((a, b) => b.at - a.at)
    .map((x) => x.row);
  return { owners: owners.map((o) => ownerRow(o, mine.get(o.id) ?? [], now)), listings, buildings: await fieldBuildingRows(repos, owners) };
}

export async function fieldOwnerDetail(repos: Repositories, auth: AuthUser, id: string): Promise<FieldOwnerDetail> {
  await requireAdmin(repos, auth);
  const o = await loadOwner(repos, id);
  const now = new Date();
  const listings = (await listingsOf(repos, [o])).get(o.id) ?? [];
  const verified = await verifiedIds(repos, listings.map((p) => p.id));
  return {
    owner: ownerRow(o, listings, now),
    listings: listings.filter((p) => !p.unitId).map((p) => listingRow(p, o, verified.has(p.id), now)),
    buildings: await fieldBuildingRows(repos, [o]),
  };
}

export async function createFieldOwner(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<FieldOwnerRow> {
  await requireAdmin(repos, auth);
  const fields = ownerFields(body);
  const same = await store(repos).query({ where: [["phone", "==", fields.phone]], limit: 1 });
  if (same[0]) throw new DomainError("conflict", `${same[0].name} is already in the list with this number.`, { phone: "taken", id: same[0].id });
  const now = Date.now();
  const o: FieldOwner = {
    id: `${FIELD_OWNER_PREFIX}${randomUUID().replace(/-/g, "").slice(0, 20)}`,
    ...fields,
    listingIds: [],
    createdBy: auth.uid,
    createdAt: now,
    updatedAt: now,
    linkedUid: null,
    linkedAt: null,
    linkedBy: null,
  };
  const { id, ...data } = o;
  await store(repos).create(id, data);
  await audit(repos, { actorId: auth.uid, action: "field_owner.create", targetType: "fieldOwner", targetId: id, before: null, after: { name: o.name, phone: o.phone } });
  return ownerRow(o, [], new Date());
}

export async function updateFieldOwner(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<FieldOwnerRow> {
  await requireAdmin(repos, auth);
  const o = await loadOpenOwner(repos, id);
  const fields = ownerFields(body);
  if (fields.phone !== o.phone) {
    const same = await store(repos).query({ where: [["phone", "==", fields.phone]], limit: 2 });
    const other = same.find((x) => x.id !== id);
    if (other) throw new DomainError("conflict", `${other.name} is already in the list with this number.`, { phone: "taken", id: other.id });
  }
  await store(repos).merge(id, { ...fields, updatedAt: Date.now() });
  const listings = await repos.properties.listByOwner(id);
  // Seekers call the number on the listing, so every listing follows the owner's.
  if (fields.phone !== o.phone || fields.whatsapp !== (o.whatsapp ?? null)) {
    await Promise.all(
      listings.map((p) => {
        const own = p.contact.whatsapp && p.contact.whatsapp !== (o.whatsapp ?? null) ? p.contact.whatsapp : null;
        return repos.properties.update(p.id, { contact: { ...p.contact, phone: fields.phone, whatsapp: own ?? fields.whatsapp } });
      }),
    );
  }
  // The name on each of their listings' pages.
  if (fields.name !== o.name) expireTags([TAGS.owner(id)]);
  await audit(repos, { actorId: auth.uid, action: "field_owner.update", targetType: "fieldOwner", targetId: id, before: { name: o.name, phone: o.phone }, after: { name: fields.name, phone: fields.phone } });
  return ownerRow({ ...o, ...fields }, listings, new Date());
}

/** Only an owner with no listings: delete those first, so nothing is left without a contact. */
export async function deleteFieldOwner(repos: Repositories, auth: AuthUser, id: string) {
  await requireAdmin(repos, auth);
  const o = await loadOwner(repos, id);
  if (o.linkedUid) throw new DomainError("conflict", "This owner was given access. The record stays as the history of that.");
  if ((await repos.properties.listByOwner(id)).length) throw new DomainError("conflict", "Delete this owner’s listings first.");
  if ((o.buildingIds ?? []).length) throw new DomainError("conflict", "Delete this owner’s properties first.");
  await store(repos).delete(id);
  await audit(repos, { actorId: auth.uid, action: "field_owner.delete", targetType: "fieldOwner", targetId: id, before: { name: o.name, phone: o.phone }, after: null });
  return { ok: true };
}

/* ----------------------------------------------------------------- listings */

export function listingFields(input: PropertyInput, o: FieldOwner) {
  return {
    type: input.type,
    sharing: input.sharing,
    title: input.title,
    rent: input.rent ?? 0,
    deposit: input.deposit,
    location: { city: input.city, locality: input.locality, address: input.address, geo: input.geo },
    photos: input.photos,
    availableFor: input.availableFor,
    contact: { phone: o.phone, whatsapp: (input.whatsapp ? normalizeIndianMobile(input.whatsapp) : null) ?? o.whatsapp ?? null, method: "both" as const },
    furnishing: input.furnishing,
    food: input.food,
    amenities: input.amenities,
    electricity: input.electricity,
    availableFrom: input.availableFrom ? parseDayKey(input.availableFrom) : null,
    description: input.description,
  } satisfies Partial<Property>;
}

/** The form's WhatsApp field is only for a number of the listing's own, not the owner's. */
function editable(p: Property, o: FieldOwner, now = new Date()) {
  const e = toEditable(p, now);
  if (e.input.whatsapp && e.input.whatsapp === (o.whatsapp ?? "")) e.input.whatsapp = "";
  return e;
}

export async function setVerifiedFlag(repos: Repositories, propertyId: string, verified: boolean, now: number) {
  await safetyStore(repos).merge(propertyId, { verified, verifiedAt: verified ? now : null, updatedAt: now });
}

/** The listing and the owner record it was added for (still theirs, or handed over since). */
async function loadFieldListing(repos: Repositories, id: string): Promise<{ p: Property; o: FieldOwner }> {
  const found = await repos.properties.get(id);
  if (!found) throw new DomainError("not_found", "Listing not found.");
  const p = { ...found, slug: (await roomSlugs(repos, [found])).get(found.id) ?? (await ensureSlug(repos, found)) };
  const direct = isFieldOwnerId(p.ownerId) ? await store(repos).get(p.ownerId) : null;
  const o = direct ?? (await store(repos).query({ where: [["listingIds", "array-contains", id]], limit: 1 }))[0];
  if (!o) throw new DomainError("not_found", "This listing wasn’t added by the team. Find it under Listings.");
  return { p, o: { ...o, listingIds: o.listingIds ?? [] } };
}

/** A listing the team may still change. */
async function loadOpenListing(repos: Repositories, id: string) {
  const found = await loadFieldListing(repos, id);
  if (found.p.ownerId !== found.o.id) throw new DomainError("conflict", "This listing is now in the owner’s own account. Changes are theirs to make.");
  // A room's listing follows its room: rent, beds and whether it is online are set on the property's page.
  if (found.p.unitId) throw new DomainError("conflict", "This is a room of a property. Change it from the property’s page.");
  return found;
}

export async function getFieldListing(repos: Repositories, auth: AuthUser, id: string): Promise<FieldListingDetail> {
  await requireAdmin(repos, auth);
  const { p, o } = await loadFieldListing(repos, id);
  const now = new Date();
  const [mine, verified] = await Promise.all([listingsOf(repos, [o]), verifiedIds(repos, [id])]);
  return { listing: listingRow(p, o, verified.has(id), now), owner: ownerRow(o, mine.get(o.id) ?? [], now), editable: editable(p, o, now) };
}

/**
 * Adds a listing for an owner and publishes it at once. Body: { ownerId, input, verified?,
 * verifiedNote? }: the tick is given only with the note of how the place was confirmed.
 */
export async function createFieldListing(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<FieldListingDetail> {
  await requireAdmin(repos, auth);
  const o = await loadOpenOwner(repos, text(body.ownerId, 64));
  const input = assertPropertyInput(body.input, "publish", { cities: await offeredCities(repos) });
  const verified = body.verified === true;
  const verifiedNote = verified ? tickNote(body.verifiedNote, "verifiedNote") : null;
  input.photos = await verifyPhotos(o.id, input.photos);
  const now = new Date();
  const created = await repos.properties.create({
    ownerId: o.id,
    ...listingFields(input, o),
    visitSlots: [],
    status: "active",
    ...newListingWindow(now),
    availabilityConfirmedAt: null,
    viewCount: 0,
    ratingSummary: emptySummary(),
    unitId: null,
    availableBeds: null,
    adminBlocked: false,
    adminBlockReason: null,
    featuredUntil: null,
    createdAt: now,
    updatedAt: now,
  });
  const p = { ...created, slug: await ensureSlug(repos, created) };
  await store(repos).update(o.id, (cur) =>
    cur ? { next: { ...withoutFieldId(cur), listingIds: [...new Set([...(cur.listingIds ?? []), p.id])], updatedAt: now.getTime() }, result: null } : { result: null },
  );
  if (verified) await setVerifiedFlag(repos, p.id, true, now.getTime());
  await audit(repos, { actorId: auth.uid, action: "field_listing.create", targetType: "property", targetId: p.id, before: null, after: { fieldOwnerId: o.id, title: p.title, verified }, note: verifiedNote });
  await sendListingEvent(repos, auth, p);
  const next = { ...o, listingIds: [...o.listingIds, p.id] };
  const mine = (await listingsOf(repos, [next])).get(o.id) ?? [];
  return { listing: listingRow(p, next, verified, now), owner: ownerRow(next, mine, now), editable: editable(p, next, now) };
}

function withoutFieldId(o: FieldOwner): Omit<FieldOwner, "id"> {
  const rest: Partial<FieldOwner> = { ...o };
  delete rest.id;
  return rest as Omit<FieldOwner, "id">;
}

/** Body: { input, verified?, verifiedNote? }. Turning the tick on needs the note; saving with it already on doesn't. */
export async function updateFieldListing(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<FieldListingDetail> {
  await requireAdmin(repos, auth);
  const { p, o } = await loadOpenListing(repos, id);
  const input = assertPropertyInput(body.input, "publish", { cities: await offeredCities(repos, p.location.city) });
  const was = (await verifiedIds(repos, [id])).has(id);
  const verified = typeof body.verified === "boolean" ? body.verified : was;
  const verifiedNote = verified && !was ? tickNote(body.verifiedNote, "verifiedNote") : null;
  input.photos = await verifyPhotos(o.id, input.photos, p.photos);
  const fields = listingFields(input, o);
  const now = new Date();
  await repos.properties.update(id, { ...fields, updatedAt: now });
  const kept = new Set(input.photos.map((x) => x.path));
  await deleteMedia(p.photos.map((x) => x.path).filter((path) => !kept.has(path)));
  if (typeof body.verified === "boolean") await setVerifiedFlag(repos, id, body.verified, now.getTime());
  await audit(repos, { actorId: auth.uid, action: "field_listing.update", targetType: "property", targetId: id, before: { title: p.title, rent: p.rent, verified: was }, after: { title: fields.title, rent: fields.rent, verified }, note: verifiedNote });
  await sendListingEvent(repos, auth, { ...p, ...fields });
  return getFieldListing(repos, auth, id);
}

/** Pause, resume, mark rented, repost for another period, or confirm it is still available. */
export async function fieldListingAction(repos: Repositories, auth: AuthUser, id: string, action: unknown): Promise<FieldListingDetail> {
  await requireAdmin(repos, auth);
  if (!TEAM_ACTIONS.includes(action as ListingAction)) throw new DomainError("invalid_input", "Unknown action.");
  const { p } = await loadOpenListing(repos, id);
  if (REVIVING.includes(action as ListingAction)) {
    if (p.adminBlocked) throw new DomainError("conflict", "This listing is blocked. Unblock it under Listings first.");
    if ((await safetyStore(repos).get(id))?.hidden) throw new DomainError("conflict", "This listing is hidden on the website. Show it again under Listings first.");
  }
  const now = new Date();
  const patch = applyListingAction(p, action as ListingAction, now);
  await repos.properties.update(id, { ...patch, updatedAt: now });
  await audit(repos, { actorId: auth.uid, action: `field_listing.${String(action)}`, targetType: "property", targetId: id, before: p.status, after: patch.status ?? p.status });
  await sendListingEvent(repos, auth, p);
  return getFieldListing(repos, auth, id);
}

export async function deleteFieldListing(repos: Repositories, auth: AuthUser, id: string) {
  await requireAdmin(repos, auth);
  const { p, o } = await loadOpenListing(repos, id);
  await repos.properties.delete(id);
  await deleteMedia(p.photos.map((x) => x.path));
  await store(repos).update(o.id, (cur) =>
    cur ? { next: { ...withoutFieldId(cur), listingIds: (cur.listingIds ?? []).filter((x) => x !== id), updatedAt: Date.now() }, result: null } : { result: null },
  );
  await audit(repos, { actorId: auth.uid, action: "field_listing.delete", targetType: "property", targetId: id, before: { fieldOwnerId: o.id, title: p.title }, after: null });
  await sendListingEvent(repos, auth, p);
  return { ok: true };
}

/* ------------------------------------------------------------------- photos */

/**
 * Whose folder a photo goes to: an owner the team added (not yet handed over), or an account
 * whose listing the team is editing.
 */
async function uploadOwner(repos: Repositories, raw: unknown): Promise<string> {
  const id = text(raw, 128);
  if (id.startsWith("fo_")) return (await loadOpenOwner(repos, id)).id;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !(await repos.users.get(id))) throw new DomainError("not_found", "Owner not found.");
  return id;
}

/** Photos go to the owner's own folder, so they stay theirs after handover. */
export async function createFieldUploadTicket(repos: Repositories, auth: AuthUser, body: { ownerId?: unknown; contentType?: unknown; size?: unknown }): Promise<UploadTicket> {
  await requireAdmin(repos, auth);
  const o = { id: await uploadOwner(repos, body.ownerId) };
  const ext = checkFile(body.contentType, body.size);
  const path = `${ownerPrefix(o.id)}${randomUUID()}.${ext}`;
  // Signed for exactly the size checked above: the URL can't be used to store anything bigger.
  const presigned = await getFileStorage().presignUpload(path, body.contentType as string, body.size as number);
  return presigned ? { mode: "direct", ...presigned } : { mode: "server" };
}

export async function uploadFieldPhoto(repos: Repositories, auth: AuthUser, ownerId: unknown, file: File): Promise<UploadedPhoto> {
  await requireAdmin(repos, auth);
  const o = { id: await uploadOwner(repos, ownerId) };
  const ext = checkFile(file.type, file.size);
  return getFileStorage().upload(`${ownerPrefix(o.id)}${randomUUID()}.${ext}`, new Uint8Array(await file.arrayBuffer()), file.type);
}

/* ----------------------------------------------------------------- handover */

/**
 * Gives the owner their listings. Body: { account }: the email they signed in to EasyStay with,
 * or their user id.
 *
 * The account becomes an owner (role "owner", as approving an owner request does) with owner
 * tools on and the number the team had as its contact number, and every listing added for them
 * moves to it. From then on they manage those listings themselves, and the team no longer can.
 */
export async function handoverFieldOwner(repos: Repositories, auth: AuthUser, id: string, body: { account?: unknown }) {
  await requireAdmin(repos, auth);
  const o = await loadOpenOwner(repos, id);
  const account = text(body.account, 200);
  if (!account) throw new DomainError("invalid_input", "Enter the email the owner signed in with.", { account: "required" });
  // The listings go to whoever this names, so only what can't be faked is matched: the email
  // Firebase Auth holds for an account, or the account's own id. A name or a number on a profile
  // is anyone's to type (as `users.email` is), so the people search is never used here.
  const found = account.includes("@") ? await accountByEmail(repos, account) : isDocId(account) ? await usersRaw(repos).get(account) : null;
  if (!found) {
    throw new DomainError("not_found", "No EasyStay account matches. Ask the owner to sign in at easystay.in once, then try again with that email.", { account: "not_found" });
  }
  const uid = found.id;
  if (uid === auth.uid) throw new DomainError("forbidden", "Use the owner’s account, not your own.");
  return linkFieldOwner(repos, auth, o, uid, { actorId: auth.uid, action: "field_owner.handover" });
}

/**
 * Hands the owner's listings to the account `uid` and leaves that account exactly as EasyStay's
 * usual path does: an owner request on file and approved. So the app's owner switches get their
 * defaults, the admin screens show who they are, and the Worker's job greets them and starts
 * their free premium as for any owner it finds approved.
 *
 * `auth` is whoever is signed in (the admin, or the owner claiming): its token carries the
 * listing events. The caller has already checked that this person may link `o` to `uid`.
 */
export async function linkFieldOwner(repos: Repositories, auth: AuthUser, o: FieldOwner, uid: string, by: { actorId: string; action: string }) {
  if (o.linkedUid) throw new DomainError("conflict", "This owner already manages their own listings.");
  const meta = await freshMeta(repos, uid);
  if (meta.banned) throw new DomainError("conflict", "That account is suspended.");
  const user = await repos.users.get(uid);
  if (!user) throw new DomainError("not_found", "User not found.");
  // The role, or the server's own note of it: a blocked person can delete their profile and sign in afresh.
  if (user.role === "blocked" || meta.ownerBlocked || meta.requestsStopped) {
    throw new DomainError("conflict", "That account is blocked from owner tools. Unblock it from its page first.");
  }

  const now = new Date();
  // Everything added for this owner: what is still under the team's record, and what a try that
  // failed half-way has already moved. Each step below only does what is left, so the same
  // handover can simply be run again.
  const ids = [...new Set([...o.listingIds, ...(await repos.properties.listByOwner(o.id)).map((p) => p.id)])];
  const added = await repos.properties.getMany(ids);
  const theirBuildings = await repos.docs<{ id: string; ownerId?: unknown }>("buildings").getMany(o.buildingIds ?? []);
  const elsewhere = [...added.map((p) => p.ownerId), ...theirBuildings.map((b) => String(b.ownerId ?? ""))].find((owner) => owner !== o.id && owner !== uid);
  if (elsewhere) {
    throw new DomainError("conflict", `A handover of this owner’s listings to another account (${elsewhere}) was started and didn’t finish. Finish it with that account.`);
  }
  const resumed = o.handover?.uid === uid ? o.handover : null;
  const started = resumed ?? { uid, role: user.role ?? null, hadSettings: !!user.owner, at: now.getTime() };
  if (!resumed) await store(repos).merge(o.id, { handover: started });

  // Owner tools: kept as they are when the person already set them up, and switched on.
  const owner: OwnerSettings = {
    contactPhone: o.phone,
    whatsappPhone: o.whatsapp ?? null,
    contactMethod: "both",
    greeting: null,
    notify: { expiryReminders: true, newRating: true, weeklySummary: false },
    visitSlots: [],
    ...user.owner,
    enabled: true,
    enabledAt: user.owner?.enabledAt ?? now,
  };
  const approved = isApprovedRole(user.role);
  if (!approved) {
    // The request they would have filled in, from what the team took down on the phone.
    const request = user.ownerRequest ?? {
      name: o.name,
      phone: o.phone,
      address: o.address || added.map((p) => [p.location.address, p.location.locality, p.location.city].filter(Boolean).join(", ")).find(Boolean) || "",
      geo: null,
    };
    await repos.users.saveOwnerRequest(uid, { request, owner, at: now });
    // Approved on the spot: the team has already spoken to them. The notice to the admins about
    // a waiting request is marked as sent, since nobody needs to act on it.
    const done = await usersRaw(repos).update<boolean>(uid, (cur) => {
      if (!cur || cur.role === "blocked") return { result: false };
      const next: Record<string, unknown> = { ...withoutId(cur), role: "owner" };
      if (next.approvalNotice === "waiting") next.approvalNotice = "sent";
      delete next.rejectReason;
      return { next, result: true };
    });
    if (!done) throw new DomainError("conflict", "That account changed just now. Try again.");
  } else if (!user.owner?.enabled) {
    await repos.users.update(uid, { owner, updatedAt: now });
  }
  if (!user.displayName.trim()) await repos.users.update(uid, { displayName: o.name, updatedAt: now });

  await repos.properties.transferOwner(o.id, uid);
  // Their properties with rooms go with the listings: the same rooms, now under their Manage.
  await transferFieldBuildings(repos, o, uid);
  // Every listing that is theirs now, whichever try moved it.
  const moved = (await repos.properties.getMany(ids)).filter((p) => p.ownerId === uid).map((p) => p.id);
  // An owner who already had settings: the listings take their number and visit times, as their own do.
  if (started.hadSettings) {
    const contact = { phone: owner.contactPhone, whatsapp: owner.whatsappPhone, method: owner.contactMethod };
    await Promise.all(moved.map((id) => repos.properties.update(id, { contact, visitSlots: owner.visitSlots })));
  }
  // The owner's record is closed and the handover logged in one write: a try that fails before
  // this is run again in full, and one that gets here can never be left without its entry.
  await repos.batch([
    { op: "merge", path: PATHS.fieldOwners, id: o.id, data: { linkedUid: uid, linkedAt: now.getTime(), linkedBy: by.actorId, claim: null, handover: null, updatedAt: now.getTime() } },
    auditOp({
      actorId: by.actorId, action: by.action, targetType: "fieldOwner", targetId: o.id,
      before: { role: started.role }, after: { uid, role: approved ? user.role : "owner", listings: moved },
    }),
  ]);
  // So the app's feed and alerts catch up with the new owner at once.
  const listings = await repos.properties.getMany(moved);
  await Promise.all(listings.filter((p) => p.status !== "draft").map((p) => sendListingEvent(repos, auth, p)));
  return { ok: true as const, uid, name: user.displayName || o.name, email: user.email, listings: moved.length };
}
