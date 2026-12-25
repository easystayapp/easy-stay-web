/**
 * Editing, pausing and deleting any owner's listing from the admin console.
 *
 * Two kinds of listing are left to where they are managed: a room of a property (its name, rent
 * and status follow the room in the app, so a change here alone would be undone or break
 * availability) and a listing the team added for an owner (it has its own screens under
 * Field team). Both can still be blocked or hidden from the Listings page.
 */
import { DomainError } from "@/lib/domain/errors";
import { normalizeIndianMobile } from "@/lib/domain/format";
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
import { audit, requireAdmin } from "./guard";
import { text } from "./team-shared";

const ACTIONS: readonly ListingAction[] = ["pause", "resume", "mark_rented", "repost"];
const REVIVING: readonly ListingAction[] = ["resume", "repost"];
const ROOM = "This listing is a room of a property. Its details and status follow the room, which the owner manages. You can block or hide it instead.";
const TEAM = "The team added this listing. Change it under Field team › Add properties.";

const lockOf = (p: Property): string | null => (p.unitId ? ROOM : p.ownerId.startsWith("fo_") ? TEAM : null);

async function load(repos: Repositories, id: string): Promise<Property> {
  const p = await repos.properties.get(id);
  if (!p) throw new DomainError("not_found", "Listing not found.");
  return p;
}

async function loadChangeable(repos: Repositories, id: string): Promise<Property> {
  const p = await load(repos, id);
  const lock = lockOf(p);
  if (lock) throw new DomainError("conflict", lock);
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
    owner: { id: p.ownerId, name: owner?.displayName ?? "", phone: p.contact.phone },
  };
}

/** Body: { input, note? }. The owner's own contact number and visit times are left as they are. */
export async function updateAdminListing(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<AdminListingEdit> {
  await requireAdmin(repos, auth);
  const p = await loadChangeable(repos, id);
  const input = assertPropertyInput(body.input, p.status === "draft" ? "draft" : "publish");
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
