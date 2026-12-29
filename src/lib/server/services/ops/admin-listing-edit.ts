/**
 * Editing, pausing and deleting any owner's listing from the admin console.
 *
 * Two kinds of listing are left to where they are managed: a room of a property (its name, rent
 * and status follow the room in the app, so a change here alone would be undone or break
 * availability) and a listing the team added for an owner (it has its own screens under
 * Field team). Both can still be blocked or hidden from the Listings page.
 */
import { DomainError } from "@/lib/domain/errors";
import { formatDate, normalizeIndianMobile } from "@/lib/domain/format";
import { parseDayKey } from "@/lib/domain/time";
import { applyListingAction, type ListingAction } from "@/lib/domain/listing";
import type { PropertySafety } from "@/lib/domain/ops";
import type { Property } from "@/lib/domain/types";
import { assertPropertyInput } from "@/lib/domain/validation";
import type { AdminListingEdit } from "@/types/api";
import type { AuthUser } from "../../auth";
import { PATHS, type Repositories } from "../../repositories/types";
import { sendListingEvent } from "../events";
import { toEditable } from "../mappers";
import { deleteMedia, verifyPhotos } from "../media";
import { ensureSlug } from "../slugs";
import { effectiveStatus } from "@/lib/domain/listing";
import { isSuperAdmin, requireSuperAdmin } from "./admin-team";
import { audit, auditOp, requireAdmin } from "./guard";
import { offeredCities, propertiesRaw, text } from "./team-shared";

const ACTIONS: readonly ListingAction[] = ["pause", "resume", "mark_rented", "repost"];
const REVIVING: readonly ListingAction[] = ["resume", "repost"];
const ROOM = "This listing is a room of a property. Its details and status follow the room, so change the room from its property. You can also block or hide the listing.";
const TEAM = "The team added this listing. Change it under Properties › Add properties.";

const lockOf = (p: Property): string | null => (p.unitId ? ROOM : p.ownerId.startsWith("fo_") ? TEAM : null);

/** The console page where a locked listing is changed: its property's rooms, or the Field team's screens. */
async function manageHref(repos: Repositories, p: Property): Promise<string | null> {
  const team = p.ownerId.startsWith("fo_");
  if (!p.unitId) return team ? `/field/properties/${encodeURIComponent(p.id)}` : null;
  const unit = await repos.docs<{ id: string; buildingId?: unknown }>("units").get(p.unitId);
  const buildingId = typeof unit?.buildingId === "string" ? unit.buildingId : null;
  if (!buildingId) return null;
  return team ? `/field/buildings/${encodeURIComponent(buildingId)}` : `/buildings/${encodeURIComponent(buildingId)}/edit`;
}

async function load(repos: Repositories, id: string): Promise<Property> {
  const p = await repos.properties.get(id);
  if (!p) throw new DomainError("not_found", "Listing not found.");
  return p;
}

async function loadChangeable(repos: Repositories, id: string): Promise<Property> {
  const p = await load(repos, id);
  const lock = lockOf(p);
  // `reason` is for the console: it says which screen the listing is changed on instead.
  if (lock) throw new DomainError("conflict", lock, { reason: lock === TEAM ? "team_added" : "room_of_property" });
  return p;
}

export async function getAdminListingEdit(repos: Repositories, auth: AuthUser, id: string): Promise<AdminListingEdit> {
  await requireAdmin(repos, auth);
  const p = await load(repos, id);
  const owner = await repos.users.get(p.ownerId);
  const locked = lockOf(p);
  const slug = locked || p.status === "draft" ? (p.slug ?? null) : await ensureSlug(repos, p);
  return {
    editable: toEditable({ ...p, slug }),
    locked,
    manageHref: locked ? await manageHref(repos, p) : null,
    featuredUntil: p.featuredUntil && p.featuredUntil.getTime() > Date.now() ? p.featuredUntil.getTime() : null,
    canFeature: await isSuperAdmin(repos, auth),
    owner: { id: p.ownerId, name: owner?.displayName ?? "", phone: p.contact.phone },
  };
}

/** Body: { input, note? }. The owner's own contact number and visit times are left as they are. */
export async function updateAdminListing(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<AdminListingEdit> {
  await requireAdmin(repos, auth);
  const p = await loadChangeable(repos, id);
  const input = assertPropertyInput(body.input, p.status === "draft" ? "draft" : "publish", { cities: await offeredCities(repos, p.location.city) });
  input.photos = await verifyPhotos(p.ownerId, input.photos, p.photos);
  const fields = {
    type: input.type,
    sharing: input.sharing,
    title: input.title,
    rent: input.rent ?? 0,
    deposit: input.deposit,
    location: { city: input.city, locality: input.locality, address: input.address, geo: input.geo },
    photos: input.photos,
    availableFor: input.availableFor,
    contact: { ...p.contact, whatsapp: input.whatsapp ? normalizeIndianMobile(input.whatsapp) : null },
    furnishing: input.furnishing,
    food: input.food,
    amenities: input.amenities,
    electricity: input.electricity,
    availableFrom: input.availableFrom ? parseDayKey(input.availableFrom) : null,
    description: input.description,
  } satisfies Partial<Property>;
  const now = new Date();
  await repos.properties.update(id, { ...fields, updatedAt: now });
  const kept = new Set(input.photos.map((x) => x.path));
  await deleteMedia(p.photos.map((x) => x.path).filter((path) => !kept.has(path)));
  await audit(repos, {
    actorId: auth.uid, action: "listing.edit", targetType: "property", targetId: id,
    before: { title: p.title, rent: p.rent, locality: p.location.locality }, after: { title: fields.title, rent: fields.rent, locality: fields.location.locality },
    note: text(body.note, 300) || null,
  });
  if (p.status !== "draft") await sendListingEvent(repos, auth, { ...p, ...fields });
  return getAdminListingEdit(repos, auth, id);
}

/** Body: { action: pause | resume | mark_rented | repost }. */
export async function adminListingAction(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<AdminListingEdit> {
  await requireAdmin(repos, auth);
  const action = body.action as ListingAction;
  if (!ACTIONS.includes(action)) throw new DomainError("invalid_input", "Unknown action.");
  const p = await loadChangeable(repos, id);
  if (REVIVING.includes(action)) {
    if (p.adminBlocked) throw new DomainError("conflict", "This listing is blocked. Unblock it first.");
    if ((await repos.docs<PropertySafety>(PATHS.safety).get(id))?.hidden) throw new DomainError("conflict", "This listing is hidden on the website. Show it again first.");
  }
  const now = new Date();
  const patch = applyListingAction(p, action, now);
  await repos.properties.update(id, { ...patch, updatedAt: now });
  await audit(repos, { actorId: auth.uid, action: `listing.${action}`, targetType: "property", targetId: id, before: p.status, after: patch.status ?? p.status });
  await sendListingEvent(repos, auth, { ...p, ...patch });
  return getAdminListingEdit(repos, auth, id);
}

/** Body: { reason }: why, kept in the audit log. The listing, its photos and its page are removed for good. */
export async function deleteAdminListing(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>) {
  await requireAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this listing is being deleted.", { reason: "required" });
  const p = await loadChangeable(repos, id);
  await repos.properties.delete(id);
  await deleteMedia(p.photos.map((x) => x.path));
  await audit(repos, { actorId: auth.uid, action: "listing.delete", targetType: "property", targetId: id, before: { ownerId: p.ownerId, title: p.title, status: p.status }, after: null, note: reason });
  if (p.status !== "draft") await sendListingEvent(repos, auth, p);
  return { ok: true };
}

/* ---------------------------------------------------------------- featured */

const FEATURE_DAYS = [7, 14, 30];
const DAY_MS = 86_400_000;

type FeatureLog = { id: string; before?: unknown; after?: unknown };

/**
 * Every time the team featured this listing: the end time it set, and the one it replaced. Read
 * from the audit log, which only the server writes. The listing's own `featuredBy` mark is not
 * enough to go by: its owner can write the listing, and the Worker, which records an owner's
 * purchase, leaves an older mark where it is.
 */
async function teamFeatureTimes(repos: Repositories, id: string): Promise<Map<number, number>> {
  const rows = await repos.docs<FeatureLog>(PATHS.audit).query({ where: [["targetId", "==", id], ["action", "==", "listing.feature"]], limit: 200 });
  const times = new Map<number, number>();
  for (const r of rows) if (typeof r.after === "number") times.set(r.after, typeof r.before === "number" ? r.before : 0);
  return times;
}

/**
 * Body: { days: 7 | 14 | 30 | 0, note? }. Shows a live listing first in its locality with a
 * Featured tag for that long, whatever the owner's plan; 0 ends it now. Rooms of a property and
 * team-added listings can be featured too. Super admin only: owners pay for this with Premium.
 *
 * `featuredUntil` is otherwise the Worker's field (an owner's own "Feature a listing" goes
 * through it), so it is written straight to the document, as a block is. Time an owner paid for
 * is never taken away: featuring can only run later than what is there, and 0 ends only what the
 * team set, giving back any of the owner's own time that is still left under it.
 */
export async function setAdminFeatured(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<{ featuredUntil: number | null }> {
  await requireSuperAdmin(repos, auth);
  const p = await load(repos, id);
  const days = Number(body.days);
  if (days !== 0 && !FEATURE_DAYS.includes(days)) throw new DomainError("invalid_input", "Choose 7, 14 or 30 days.", { days: "invalid" });
  const now = Date.now();
  const stored = (await propertiesRaw(repos).get(id))?.featuredUntil;
  const current = Math.max(typeof stored === "number" ? stored : 0, p.featuredUntil?.getTime() ?? 0);

  let until: number;
  if (days > 0) {
    if (p.adminBlocked) throw new DomainError("conflict", "This listing is blocked. Unblock it first.");
    if (effectiveStatus(p, new Date(now)) !== "active") throw new DomainError("conflict", "Only a listing that is online can be featured.");
    until = now + days * DAY_MS;
    if (current > until) {
      throw new DomainError("conflict", `This listing is already featured until ${formatDate(new Date(current))}, longer than ${days} days from now. Choose a longer time or leave it as it is.`);
    }
  } else {
    const team = await teamFeatureTimes(repos, id);
    if (current > now && !team.has(current)) {
      throw new DomainError("conflict", "This listing's featured time was bought by the owner, so the team can't end it. Block or hide the listing if it has to come down.");
    }
    // What the team's featuring replaced, back to a time that wasn't the team's (the owner's own).
    let under = current > now ? (team.get(current) ?? 0) : 0;
    for (let i = 0; i < team.size && team.has(under); i++) under = team.get(under) ?? 0;
    until = under > now && !team.has(under) ? under : 0;
  }
  await repos.batch([
    { op: "merge", path: "properties", id, data: { featuredUntil: until, featuredBy: days > 0 ? "team" : null } },
    auditOp({ actorId: auth.uid, action: days > 0 ? "listing.feature" : "listing.unfeature", targetType: "property", targetId: id, before: current || null, after: until || null, note: text(body.note, 300) || null }),
  ]);
  return { featuredUntil: until || null };
}
