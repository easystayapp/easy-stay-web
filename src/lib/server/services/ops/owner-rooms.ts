/**
 * A super admin changing an owner's own property: its details, rooms, beds and tenants.
 *
 * Every change is made the way the owner's own Manage screens make it. A room, its online
 * listing and the tenant who starts or ends with it are planned together by the same pure
 * planner (`@/lib/manage/edit`, a port of the app's use cases) and written in one batch, as the
 * owner, so the app, the rules and the Worker see nothing they wouldn't see from the owner.
 * Who really did it is in the audit log.
 */
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { DomainError } from "@/lib/domain/errors";
import { TENANT_STILL_THERE, addTenant, describeListing, makeToLet, planUnitEdit, relist, stopToLet, tenantStillThere, updateUnit, vacate, type EditOptions, type Editor, type UnitChange } from "@/lib/manage/edit";
import { buildingFromFirestore, buildingToFirestore, contactToFirestore, listingFromFirestore, listingToFirestore, noticeToFirestore, ownerSettingsFromFirestore, tenancyFromFirestore, tenancyOrNull, tenancyToFirestore, unitFromFirestore, unitToFirestore } from "@/lib/manage/mappers";
import {
  AMENITY_CODES,
  ELECTRICITY_CODES,
  END_REASONS,
  FURNISHING_CODES,
  GENDER_CODES,
  KIND_UNIT_TYPES,
  MAX_FLOOR,
  MAX_RENT,
  MAX_ROOMS_PER_FLOOR,
  MAX_TENANTS_PER_BUILDING,
  ManageError,
  TENANT_LIMIT_MESSAGE,
  UNIT_SIZES,
  type Bed,
  type Building,
  type EndReason,
  type Listing,
  type PropertyTypeCode,
  type TenantInput,
  type Tenancy,
  type Unit,
  appPhone,
  bed,
  bedKeys,
  compareUnits,
  isEmpty,
  isFull,
  sequenceNumbers,
  tenantsInBuilding,
  toLetCount,
  unitName,
} from "@/lib/manage/models";
import type { OwnerBuildingEdit, OwnerRoomEdit } from "@/types/api";
import type { AuthUser } from "../../auth";
import { PATHS, type BatchOp, type Repositories } from "../../repositories/types";
import { sendEvent } from "../events";
import { isSuperAdmin, requireSuperAdmin } from "./admin-team";
import { audit, requireAdmin } from "./guard";
import { str, text, usersRaw, without, withoutId, type Raw } from "./team-shared";

const buildings = (r: Repositories) => r.docs<Raw>("buildings");
const units = (r: Repositories) => r.docs<Raw>("units");
const tenancies = (r: Repositories) => r.docs<Raw>("tenancies");
const listings = (r: Repositories) => r.docs<Raw>("properties");
const contactPath = (listingId: string) => `properties/${listingId}/private`;
const newId = () => randomUUID().replace(/-/g, "").slice(0, 20);

/** The planner refuses with a ManageError written for owners; it reads as well for the team. */
async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ManageError) throw new DomainError(e.kind === "notFound" ? "not_found" : e.kind === "invalid" ? "invalid_input" : "conflict", e.message);
    throw e;
  }
}

/* ------------------------------------------------------------- reading */

async function loadBuilding(repos: Repositories, id: string): Promise<Building> {
  const d = await buildings(repos).get(id);
  const b = d ? buildingFromFirestore(id, d) : null;
  if (!b) throw new DomainError("not_found", "Property not found.");
  // `reason` is for the console, which sends the admin to the Field team's screen for it.
  if (b.ownerId.startsWith("fo_")) throw new DomainError("conflict", "The team added this property. Change it under Properties › Add properties.", { reason: "team_added" });
  return b;
}

async function unitsOf(repos: Repositories, buildingId: string): Promise<Unit[]> {
  const rows = await units(repos).query({ where: [["buildingId", "==", buildingId]], limit: 600 });
  return rows.flatMap((d) => unitFromFirestore(d.id, d) ?? []).sort(compareUnits);
}

async function tenanciesOf(repos: Repositories, buildingId: string): Promise<Tenancy[]> {
  // A record with neither a move-in nor a created date is left out, as in the owner's own Manage.
  return (await tenancies(repos).query({ where: [["buildingId", "==", buildingId]], limit: 2000 })).flatMap((d) => tenancyOrNull(d.id, d) ?? []);
}

async function listingOf(repos: Repositories, u: Unit, now: number): Promise<Listing | null> {
  const d = u.listingId ? await listings(repos).get(u.listingId) : null;
  return d ? listingFromFirestore(d.id, d, now) : null;
}

function roomOf(u: Unit, listing: Listing | null, byId: Map<string, Tenancy>): OwnerRoomEdit {
  return {
    id: u.id,
    floor: u.floor,
    number: u.number,
    name: unitName(u),
    type: u.type,
    size: u.size,
    rent: u.rent,
    deposit: u.deposit,
    listing: listing ? { id: listing.id, status: listing.status, blocked: listing.adminBlocked } : null,
    beds: Object.entries(u.beds)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, b]) => {
        const t = b.tenancyId ? byId.get(b.tenancyId) : undefined;
        return {
          key,
          toLet: b.toLet,
          tenancyId: b.tenancyId,
          tenant: t ? { id: t.id, name: t.name, phone: t.phone, rent: t.rent, deposit: t.deposit, joinedAt: t.joinedAt, dueDay: t.dueDay, linked: t.linkedUid !== null, noticeDate: t.notice?.date ?? null } : null,
        };
      }),
  };
}

export async function getOwnerBuilding(repos: Repositories, auth: AuthUser, id: string): Promise<OwnerBuildingEdit> {
  await requireAdmin(repos, auth);
  const b = await loadBuilding(repos, id);
  const now = Date.now();
  const [rooms, stays, owner] = await Promise.all([unitsOf(repos, id), tenanciesOf(repos, id), usersRaw(repos).get(b.ownerId)]);
  const byId = new Map(stays.map((t) => [t.id, t]));
  const found = await Promise.all(rooms.map((u) => listingOf(repos, u, now)));
  const rows = rooms.map((u, i) => roomOf(u, found[i], byId));
  const roomName = new Map(rooms.map((u) => [u.id, unitName(u)]));
  const floors = [...new Set(rows.map((r) => r.floor))].sort((x, y) => x - y);
  return {
    canEdit: await isSuperAdmin(repos, auth),
    building: {
      id: b.id, ownerId: b.ownerId, ownerName: str(owner?.name) ?? str(owner?.email) ?? "", name: b.name, kind: b.kind,
      city: b.location.city, locality: b.location.locality, houseNumber: b.location.houseNumber, landmark: b.location.landmark, pinCode: b.location.pinCode,
      gender: b.gender, furnishing: b.furnishing, food: b.food, amenities: b.amenities, electricity: b.electricity, description: b.description,
      showWhenFull: b.showWhenFull, photos: b.photoUrls.length,
    },
    floors: floors.map((floor) => ({ floor, rooms: rows.filter((r) => r.floor === floor) })),
    former: stays
      .filter((t) => t.leftAt !== null)
      .sort((a, z) => (z.leftAt ?? 0) - (a.leftAt ?? 0))
      .slice(0, 200)
      .map((t) => ({ id: t.id, name: t.name, phone: t.phone, room: roomName.get(t.unitId) ?? "A removed room", leftAt: t.leftAt ?? 0 })),
  };
}

/* -------------------------------------------------- one atomic room edit */

/**
 * "Mark vacant" frees a bed whose tenant record is said to be gone (`EditOptions.missingTenancyId`).
 * A record that is there with no move-out (a page only failed to load it) still has rent and a
 * deposit on it, so the bed stays theirs: the same refusal as the owner's own Manage.
 */
export async function assertTenantGone(repos: Repositories, tenancyId: string): Promise<void> {
  const d = await tenancies(repos).get(tenancyId);
  if (tenantStillThere(d ? withoutId(d) : null)) throw new DomainError("conflict", TENANT_STILL_THERE);
}

/** The owner as the planner knows them: their id, and the numbers a listing goes online with. */
async function ownerEditor(repos: Repositories, ownerId: string): Promise<Editor> {
  const u = await usersRaw(repos).get(ownerId);
  const settings = ownerSettingsFromFirestore(u?.ownerSettings);
  if (!settings) throw new DomainError("conflict", "This owner has no contact numbers saved. Add them under All users first.");
  return { id: ownerId, ownerToolsOn: true, settings };
}

/**
 * Applies `change` to a room and writes everything that follows from it: the room, its listing
 * (and the contact numbers of a listing that goes online), and the tenant who starts or ends.
 */
async function editRoom(repos: Repositories, auth: AuthUser, unitId: string, e: { change: UnitChange; opts: EditOptions }): Promise<{ unit: Unit; listingWas: Listing["status"] | null }> {
  const now = Date.now();
  const raw = await units(repos).get(unitId);
  const unit = raw ? unitFromFirestore(unitId, raw) : null;
  if (!unit) throw new DomainError("not_found", "Room not found.");
  const building = await loadBuilding(repos, unit.buildingId);
  const listing = await listingOf(repos, unit, now);
  if (e.opts.publish) {
    if (listing?.adminBlocked) throw new DomainError("conflict", "This room’s listing is blocked. Unblock it under Listings before putting it online.");
    // Hidden by the team (propertySafety.hidden): only showing it again brings it back, never an edit here.
    if (listing && (await repos.docs<{ id: string; hidden?: unknown }>(PATHS.safety).get(listing.id))?.hidden === true) {
      throw new DomainError("conflict", "This room’s listing is hidden on the website. Show it again under Listings before putting it online.");
    }
    if (building.photoUrls.length < 3) throw new DomainError("conflict", "The property needs at least 3 photos before a room can go online. The owner adds them in Manage.");
  }
  const who = await ownerEditor(repos, building.ownerId);
  const plan = planUnitEdit({ unit, building, listing }, e.change, who, now, newId(), e.opts);
  const by = { updatedBy: building.ownerId };
  const ops: BatchOp[] = [{ op: "set", path: "units", id: unitId, data: unitToFirestore(plan.unit) }];
  if (plan.started) ops.push({ op: "set", path: "tenancies", id: plan.started.id, data: { ...tenancyToFirestore(plan.started), ...by } });
  if (plan.endedId) ops.push({ op: "merge", path: "tenancies", id: plan.endedId, data: { leftAt: plan.endedAt, endReason: plan.endReason, ...by } });
  if (plan.notice) ops.push({ op: "merge", path: "tenancies", id: plan.notice[0], data: { notice: noticeToFirestore(plan.notice[1]), ...by } });
  if (plan.listing) {
    const doc = listingToFirestore(plan.listing);
    if (plan.newListing) {
      ops.push({ op: "set", path: "properties", id: plan.listing.id, data: doc });
    } else {
      // View counters are the Worker's; a new period restarts its own.
      delete doc.ownerId;
      delete doc.totalViews;
      if (!plan.renewed) delete doc.periodViews;
      ops.push({ op: "merge", path: "properties", id: plan.listing.id, data: doc });
    }
    if (plan.contact) ops.push({ op: "set", path: contactPath(plan.listing.id), id: "contact", data: contactToFirestore(plan.contact, plan.listing.ownerId) });
  }
  // The plan replaces the whole room, so it may only be written over the room it was made from:
  // the owner or a caretaker may have added a tenant in the app since it was read.
  // Read as late as the store allows (it has no transaction across documents), right before the write.
  if (e.opts.missingTenancyId) await assertTenantGone(repos, e.opts.missingTenancyId);
  const unchanged = (cur: Raw | null) => !!cur && isDeepStrictEqual(withoutId(cur), withoutId(raw!));
  const stale = () => new DomainError("conflict", "This room changed while you were editing. Reload and try again.");
  if (ops.length === 1) {
    // Only the room changes: compared and saved in one transaction, so nothing can slip in between.
    const saved = await units(repos).update<boolean>(unitId, (cur) => (unchanged(cur) ? { next: unitToFirestore(plan.unit), result: true } : { result: false }));
    if (!saved) throw stale();
  } else {
    // A listing or a tenant goes with the room, all in one batch. The store has no transaction
    // across documents, so the room is read once more right before: a change in the instant
    // between that read and the write can still be missed.
    if (!unchanged(await units(repos).get(unitId))) throw stale();
    await repos.batch(ops);
  }
  if (plan.listing) sendEvent(auth, { type: "listing", id: plan.listing.id, city: plan.listing.location.city });
  return { unit: plan.unit, listingWas: listing?.status ?? null };
}

/* ------------------------------------------------------------ the property */

const oneOf = <T extends string>(values: readonly T[], v: unknown): T | null => (values.includes(v as T) ? (v as T) : null);

/**
 * Body: { name, locality, houseNumber, landmark, pinCode, gender, furnishing, food, amenities,
 * electricity, description, showWhenFull }. City, map pin and photos stay as the owner set them.
 */
export async function updateOwnerBuilding(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const b = await loadBuilding(repos, id);
  const errors: Record<string, string> = {};
  const name = text(body.name, 80);
  if (name.length < 2) errors.name = "Enter the property’s name.";
  const locality = text(body.locality, 60);
  if (!locality) errors.locality = "Enter the locality.";
  const gender = oneOf(GENDER_CODES, body.gender);
  if (!gender) errors.gender = "Choose who it is for.";
  const pinCode = text(body.pinCode, 6);
  if (pinCode && !/^\d{6}$/.test(pinCode)) errors.pinCode = "A PIN code has 6 digits.";
  const first = Object.values(errors)[0];
  if (first || !gender) throw new DomainError("invalid_input", first ?? "Check the details.", errors);
  const next: Building = {
    ...b,
    name,
    location: { ...b.location, locality, houseNumber: text(body.houseNumber, 200), landmark: text(body.landmark, 120), pinCode },
    gender,
    furnishing: oneOf(FURNISHING_CODES, body.furnishing),
    food: body.food === true,
    amenities: AMENITY_CODES.filter((a) => Array.isArray(body.amenities) && body.amenities.includes(a)),
    electricity: oneOf(ELECTRICITY_CODES, body.electricity),
    description: text(body.description, 1500),
    showWhenFull: typeof body.showWhenFull === "boolean" ? body.showWhenFull : b.showWhenFull,
  };
  // Merge: the tenants list, members, food menu and photos have their own writers.
  await buildings(repos).merge(id, buildingToFirestore(next));
  const now = Date.now();
  for (const u of await unitsOf(repos, id)) {
    const p = await listingOf(repos, u, now);
    if (!p) continue;
    // Details only: counters and the listing's period are never written from here.
    const kept = new Set(["totalViews", "periodViews", "status", "publishedAt", "expiresAt", "ownerId", "unitId", "availableBeds"]);
    const doc: Record<string, unknown> = Object.fromEntries(Object.entries(listingToFirestore(describeListing(p, u, next))).filter(([k]) => !kept.has(k)));
    // "Keep showing when full" switched off: full rooms go offline.
    if (!next.showWhenFull && p.status === "ACTIVE" && toLetCount(u) === 0) doc.status = isFull(u) ? "RENTED" : "PAUSED";
    await listings(repos).merge(p.id, doc);
    sendEvent(auth, { type: "listing", id: p.id, city: next.location.city });
  }
  await audit(repos, { actorId: auth.uid, action: "owner_building.edit", targetType: "building", targetId: id, before: { name: b.name, locality: b.location.locality }, after: { name, locality }, note: text(body.note, 300) || null });
  return getOwnerBuilding(repos, auth, id);
}

async function removeRoom(repos: Repositories, auth: AuthUser, u: Unit) {
  if (!isEmpty(u)) throw new DomainError("conflict", `${unitName(u)} has a tenant. Record their move-out first.`);
  const ops: BatchOp[] = [];
  const p = u.listingId ? await listings(repos).get(u.listingId) : null;
  if (p) ops.push({ op: "delete", path: contactPath(p.id), id: "contact" }, { op: "delete", path: "properties", id: p.id });
  ops.push({ op: "delete", path: "units", id: u.id });
  await repos.batch(ops);
  if (p) sendEvent(auth, { type: "listing", id: p.id, city: String(p.city ?? "") });
}

/**
 * Deletes the property with its rooms and their listings. Refused while anyone lives there.
 * Records of tenants who moved out are kept, as when the owner deletes a property. Body: { reason }.
 */
export async function deleteOwnerBuilding(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>) {
  await requireSuperAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this property is being deleted.", { reason: "required" });
  const b = await loadBuilding(repos, id);
  const rooms = await unitsOf(repos, id);
  const lived = rooms.find((u) => !isEmpty(u));
  if (lived) throw new DomainError("conflict", `${unitName(lived)} has a tenant. Record every move-out before deleting the property.`);
  for (const u of rooms) await removeRoom(repos, auth, u);
  // Its private documents (UPI ID, house info) go first: they would outlive it.
  await repos.batch([
    { op: "delete", path: `buildings/${id}/private`, id: "payment" },
    { op: "delete", path: `buildings/${id}/private`, id: "house" },
    { op: "delete", path: "buildings", id },
  ]);
  await audit(repos, { actorId: auth.uid, action: "owner_building.delete", targetType: "building", targetId: id, before: { ownerId: b.ownerId, name: b.name, rooms: rooms.length }, after: null, note: reason });
  return { ok: true };
}

/* ------------------------------------------------------------------ rooms */

function roomInput(b: Building, body: Record<string, unknown>, current?: Unit) {
  const type = (current?.type ?? oneOf(KIND_UNIT_TYPES[b.kind], body.type)) as PropertyTypeCode | null;
  if (!type || !KIND_UNIT_TYPES[b.kind].includes(type)) throw new DomainError("invalid_input", "Choose the kind of room.", { type: "invalid" });
  const size = typeof body.size === "string" ? body.size : (current?.size ?? "");
  if (!UNIT_SIZES[type].includes(size)) throw new DomainError("invalid_input", "Choose the size.", { size: "invalid" });
  const rent = typeof body.rent === "number" ? Math.trunc(body.rent) : (current?.rent ?? 0);
  if (!(rent > 0 && rent <= MAX_RENT)) throw new DomainError("invalid_input", "Enter the monthly rent.", { rent: "invalid" });
  const deposit = body.deposit === undefined ? (current?.deposit ?? null) : body.deposit === null || body.deposit === "" ? null : Math.trunc(Number(body.deposit));
  if (deposit !== null && !(deposit >= 0 && deposit <= 10 * MAX_RENT)) throw new DomainError("invalid_input", "That deposit doesn’t look right.", { deposit: "invalid" });
  const floor = typeof body.floor === "number" ? Math.trunc(body.floor) : (current?.floor ?? NaN);
  if (!(floor >= 0 && floor <= MAX_FLOOR)) throw new DomainError("invalid_input", `Choose a floor from 0 (ground) to ${MAX_FLOOR}.`, { floor: "invalid" });
  return { type, size, rent, deposit, floor };
}

async function assertFree(repos: Repositories, buildingId: string, numbers: string[], except?: string) {
  const norm = (s: string) => s.trim().toLowerCase();
  const taken = new Set((await unitsOf(repos, buildingId)).filter((u) => u.id !== except).map((u) => norm(u.number)));
  const clash = numbers.find((n) => taken.has(norm(n)));
  if (clash) throw new DomainError("conflict", `Room ${clash} is already in this property.`, { number: "duplicate" });
}

/** Body: { floor, first, count, type, size, rent, deposit? }. The rooms start vacant and offline. */
export async function addOwnerRooms(repos: Repositories, auth: AuthUser, buildingId: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const b = await loadBuilding(repos, buildingId);
  const f = roomInput(b, body);
  const first = text(body.first, 12);
  const count = typeof body.count === "number" ? Math.trunc(body.count) : 1;
  if (!first) throw new DomainError("invalid_input", "Enter the first room number.", { first: "required" });
  if (!(count >= 1 && count <= MAX_ROOMS_PER_FLOOR)) throw new DomainError("invalid_input", `Add 1 to ${MAX_ROOMS_PER_FLOOR} rooms at a time.`, { count: "invalid" });
  const numbers = sequenceNumbers(first, count);
  await assertFree(repos, buildingId, numbers);
  await repos.batch(
    numbers.map((number): BatchOp => {
      const u: Unit = { id: newId(), ownerId: b.ownerId, buildingId, floor: f.floor, number, type: f.type, size: f.size, rent: f.rent, deposit: f.deposit, beds: Object.fromEntries(bedKeys(f.type, f.size).map((k): [string, Bed] => [k, bed()])), listingId: null };
      return { op: "set", path: "units", id: u.id, data: unitToFirestore(u) };
    }),
  );
  await audit(repos, { actorId: auth.uid, action: "owner_rooms.add", targetType: "building", targetId: buildingId, before: null, after: { floor: f.floor, numbers, size: f.size, rent: f.rent } });
  return getOwnerBuilding(repos, auth, buildingId);
}

async function loadUnit(repos: Repositories, unitId: string): Promise<Unit> {
  const d = await units(repos).get(unitId);
  const u = d ? unitFromFirestore(unitId, d) : null;
  if (!u) throw new DomainError("not_found", "Room not found.");
  return u;
}

/** Body: any of { number, floor, size, rent, deposit }. A smaller size is refused while its beds are lived in. */
export async function updateOwnerRoom(repos: Repositories, auth: AuthUser, unitId: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const u = await loadUnit(repos, unitId);
  const b = await loadBuilding(repos, u.buildingId);
  const f = roomInput(b, body, u);
  const number = body.number === undefined ? u.number : text(body.number, 12);
  if (!number) throw new DomainError("invalid_input", "Enter the room number.", { number: "required" });
  await assertFree(repos, u.buildingId, [number], u.id);
  await guarded(() => editRoom(repos, auth, unitId, updateUnit({ floor: f.floor, number, type: f.type, size: f.size, rent: f.rent, deposit: f.deposit })));
  await audit(repos, { actorId: auth.uid, action: "owner_room.edit", targetType: "unit", targetId: unitId, before: { number: u.number, size: u.size, rent: u.rent }, after: { number, size: f.size, rent: f.rent } });
  return getOwnerBuilding(repos, auth, u.buildingId);
}

/** Body: { reason }. Only a room nobody lives in. */
export async function deleteOwnerRoom(repos: Repositories, auth: AuthUser, unitId: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this room is being deleted.", { reason: "required" });
  const u = await loadUnit(repos, unitId);
  await loadBuilding(repos, u.buildingId);
  await removeRoom(repos, auth, u);
  await audit(repos, { actorId: auth.uid, action: "owner_room.delete", targetType: "unit", targetId: unitId, before: { buildingId: u.buildingId, number: u.number }, after: null, note: reason });
  return getOwnerBuilding(repos, auth, u.buildingId);
}

/**
 * Body: { action: "offer" | "withdraw" | "repost", bed? }: puts a vacant bed (or every vacant one)
 * online for 15 days, takes it off, or reposts the room for another 15 days.
 */
export async function setOwnerRoomOnline(repos: Repositories, auth: AuthUser, unitId: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const u = await loadUnit(repos, unitId);
  const bedKey = typeof body.bed === "string" && body.bed in u.beds ? body.bed : undefined;
  const e = body.action === "offer" ? makeToLet(bedKey) : body.action === "withdraw" ? stopToLet(bedKey) : body.action === "repost" ? relist() : null;
  if (!e) throw new DomainError("invalid_input", "Unknown action.");
  const done = await guarded(() => editRoom(repos, auth, unitId, e));
  await audit(repos, { actorId: auth.uid, action: `owner_room.${String(body.action)}`, targetType: "unit", targetId: unitId, before: { toLet: toLetCount(u), listing: done.listingWas }, after: bedKey ?? "all" });
  return getOwnerBuilding(repos, auth, u.buildingId);
}

/* ---------------------------------------------------------------- tenants */

function tenantInput(body: Record<string, unknown>, current?: Tenancy): TenantInput {
  const errors: Record<string, string> = {};
  const name = text(body.name ?? current?.name, 60);
  if (name.length < 2) errors.name = "Enter the tenant’s name.";
  const phone = text(body.phone ?? current?.phone, 20);
  if (phone.replace(/\D/g, "").slice(-10).length !== 10) errors.phone = "Enter a 10-digit mobile number.";
  const rent = typeof body.rent === "number" ? Math.trunc(body.rent) : (current?.rent ?? 0);
  if (!(rent > 0 && rent <= MAX_RENT)) errors.rent = "Enter the monthly rent.";
  const deposit = typeof body.deposit === "number" ? Math.max(0, Math.trunc(body.deposit)) : (current?.deposit ?? 0);
  const joinedAt = typeof body.joinedAt === "number" && body.joinedAt > 0 ? body.joinedAt : (current?.joinedAt ?? Date.now());
  if (joinedAt > Date.now() + 366 * 86_400_000) errors.joinedAt = "That joining date is too far ahead.";
  const due = body.dueDay === undefined ? (current?.dueDay ?? null) : body.dueDay === null || body.dueDay === "" ? null : Math.trunc(Number(body.dueDay));
  if (due !== null && !(due >= 1 && due <= 28)) errors.dueDay = "The rent day is from 1 to 28.";
  const first = Object.values(errors)[0];
  if (first) throw new DomainError("invalid_input", first, errors);
  return { name, phone, rent, deposit, joinedAt, dueDay: due };
}

/**
 * One tenant's record. `undated` marks one with neither a move-in nor a created date: the lists
 * leave those out (their dates would read as 1970), but it still loads here, so the team can end
 * it or give it its joining date.
 */
async function loadTenancy(repos: Repositories, id: string): Promise<{ t: Tenancy; undated: boolean }> {
  const d = await tenancies(repos).get(id);
  if (!d) throw new DomainError("not_found", "Tenant not found.");
  const t = tenancyFromFirestore(id, d);
  await loadBuilding(repos, t.buildingId);
  return { t, undated: tenancyOrNull(id, d) === null };
}

/** Body: { bed, name, phone, rent, deposit?, joinedAt?, dueDay? }. The bed goes offline in the same write. */
export async function addOwnerTenant(repos: Repositories, auth: AuthUser, unitId: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const u = await loadUnit(repos, unitId);
  const bedKey = text(body.bed, 12);
  const input = tenantInput({ ...body, rent: typeof body.rent === "number" ? body.rent : u.rent });
  if (tenantsInBuilding(await unitsOf(repos, u.buildingId), u.buildingId) >= MAX_TENANTS_PER_BUILDING) throw new DomainError("conflict", TENANT_LIMIT_MESSAGE);
  const id = newId();
  await guarded(async () => editRoom(repos, auth, unitId, addTenant(unitId, bedKey, input, id, Date.now())));
  await audit(repos, { actorId: auth.uid, action: "owner_tenant.add", targetType: "tenancy", targetId: id, before: null, after: { unitId, bed: bedKey, name: input.name, rent: input.rent } });
  return getOwnerBuilding(repos, auth, u.buildingId);
}

/** Body: any of { name, phone, rent, deposit, joinedAt, dueDay }. Rent already marked paid is left alone. */
export async function updateOwnerTenant(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const { t, undated } = await loadTenancy(repos, id);
  // Never saved with the 1970 a missing date reads as: the edit has to say when they joined.
  if (undated && !(typeof body.joinedAt === "number" && body.joinedAt > 0)) {
    throw new DomainError("invalid_input", "This tenant’s record has no joining date. Enter it to save the record.", { joinedAt: "required" });
  }
  const input = tenantInput(body, t);
  const changes = { name: input.name, phone: appPhone(input.phone), rent: input.rent, deposit: input.deposit, joinedAt: input.joinedAt, updatedBy: t.ownerId };
  if (input.dueDay !== null) {
    await tenancies(repos).merge(id, { ...changes, dueDay: input.dueDay });
  } else {
    // "The day they joined" is stored as no `dueDay` at all (tenancyToFirestore). A merge can't
    // take a field away, so the record is written back without it, in a transaction on the
    // record as it is then: a payment marked meanwhile is kept.
    await tenancies(repos).update(id, (cur) => (cur ? { next: { ...without(cur, "id", "dueDay"), ...changes }, result: null } : { result: null }));
  }
  await audit(repos, {
    actorId: auth.uid, action: "owner_tenant.edit", targetType: "tenancy", targetId: id,
    before: { name: t.name, phone: t.phone, rent: t.rent, deposit: t.deposit, dueDay: t.dueDay },
    after: { name: input.name, phone: appPhone(input.phone), rent: input.rent, deposit: input.deposit, dueDay: input.dueDay },
  });
  return getOwnerBuilding(repos, auth, t.buildingId);
}

/** Records a move-out today. Body: { toLet, reason? }: `toLet` puts the bed online again for 15 days. */
export async function vacateOwnerTenant(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const { t } = await loadTenancy(repos, id);
  if (t.leftAt !== null) throw new DomainError("conflict", "This tenant has already moved out.");
  const reason: EndReason | null = oneOf(END_REASONS, body.reason);
  await guarded(() => editRoom(repos, auth, t.unitId, vacate(t, body.toLet === true, reason)));
  await audit(repos, { actorId: auth.uid, action: "owner_tenant.move_out", targetType: "tenancy", targetId: id, before: { unitId: t.unitId, bed: t.bed, name: t.name }, after: { toLet: body.toLet === true, reason } });
  return getOwnerBuilding(repos, auth, t.buildingId);
}

/**
 * Deletes the record of a tenant who has moved out, with the rent they reported for it. The
 * owner's collected-rent totals lose this tenant's months. Body: { reason }.
 */
export async function deleteOwnerTenant(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<OwnerBuildingEdit> {
  await requireSuperAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this tenant record is being deleted.", { reason: "required" });
  const { t } = await loadTenancy(repos, id);
  if (t.leftAt === null) throw new DomainError("conflict", "This tenant still lives here. Record their move-out first.");
  const months = await repos.docs<Raw>("rentMonths").query({ where: [["tenancyId", "==", id]], limit: 200 });
  await repos.batch([...months.map((m): BatchOp => ({ op: "delete", path: "rentMonths", id: m.id })), { op: "delete", path: "tenancies", id }]);
  await audit(repos, { actorId: auth.uid, action: "owner_tenant.delete", targetType: "tenancy", targetId: id, before: { buildingId: t.buildingId, name: t.name, phone: t.phone, joinedAt: t.joinedAt, leftAt: t.leftAt, paidMonths: Object.keys(t.payments).length }, after: null, note: reason });
  return getOwnerBuilding(repos, auth, t.buildingId);
}
