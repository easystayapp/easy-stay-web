/**
 * Properties with floors, rooms and beds that EasyStay's team registers for an owner.
 *
 * They are stored exactly as an owner's own are in Manage and in the app: one `buildings/{id}`
 * (the property and what all its rooms share), one `units/{id}` per room or flat (floor, number,
 * size, rent, beds), and one listing per room that has a free bed, named "{property} · Room 101".
 * So seekers see one card and the rooms floor by floor, and after the handover the owner finds
 * the property under Manage › Properties with every room in place, ready for tenants.
 *
 * There are no tenants here: a bed is either free (offered online) or not offered. A room with a
 * free bed is online; with none it is paused. The owner fills in who lives where once it is theirs.
 */
import { randomUUID } from "node:crypto";
import { DomainError } from "@/lib/domain/errors";
import { daysLeft, effectiveStatus, newListingWindow } from "@/lib/domain/listing";
import { emptySummary } from "@/lib/domain/rating";
import type { Photo, Property, PropertyType, SharingOption } from "@/lib/domain/types";
import { SHARING_BY_TYPE } from "@/lib/domain/catalog";
import { assertPropertyInput, type PropertyInput } from "@/lib/domain/validation";
import { buildingFromFirestore, buildingToFirestore, unitFromFirestore, unitToFirestore } from "@/lib/manage/mappers";
import {
  type Bed,
  type Building,
  type BuildingKind,
  KIND_UNIT_TYPES,
  MAX_FLOOR,
  MAX_ROOMS_PER_FLOOR,
  type Unit,
  bed,
  bedKeys,
  cleanFloors,
  compareUnits,
  sequenceNumbers,
  toLetCount,
  unitName,
} from "@/lib/manage/models";
import type { FieldBuildingDetail, FieldBuildingRow, FieldRoom } from "@/types/api";
import type { AuthUser } from "../../auth";
import { AMENITY, ELECTRICITY, FURNISHING, GENDER, SIZE, TYPE, cityIn, cityIndex, cityOut, photoPath } from "../../repositories/firestore/schema";
import { PATHS, type BatchOp, type Repositories } from "../../repositories/types";
import { getCatalog } from "../content";
import { sendListingEvent } from "../events";
import { deleteMedia, verifyPhotos } from "../media";
import { ensureBuildingSlug, ensureSlug } from "../slugs";
import { type FieldOwner, fieldOwnerStore, listingFields, listingRow, listingsOf, loadOpenOwner, loadOwner, ownerRow, setVerifiedFlag, verifiedIds } from "./field";
import { audit, requireAdmin } from "./guard";
import { chunked, offeredCities, text, tickNote } from "./team-shared";

type Raw = { id: string } & Record<string, unknown>;
const buildings = (repos: Repositories) => repos.docs<Raw>("buildings");
const units = (repos: Repositories) => repos.docs<Raw>("units");
const newId = () => randomUUID().replace(/-/g, "").slice(0, 20);
const withoutId = ({ id: _id, ...rest }: Raw) => {
  void _id;
  return rest;
};

const MAX_ROOMS = 300;

/* ------------------------------------------------------------- reading */

async function cities(repos: Repositories) {
  return cityIndex((await getCatalog(repos)).cities);
}

async function loadBuilding(repos: Repositories, id: string): Promise<Building> {
  const d = await buildings(repos).get(id);
  const b = d ? buildingFromFirestore(id, d) : null;
  if (!b) throw new DomainError("not_found", "Property not found.");
  return b;
}

async function unitsOf(repos: Repositories, buildingId: string): Promise<Unit[]> {
  const rows = await units(repos).query({ where: [["buildingId", "==", buildingId]], limit: MAX_ROOMS + 50 });
  return rows.flatMap((d) => unitFromFirestore(d.id, d) ?? []).sort(compareUnits);
}

/** The owner record a property was registered for (theirs still, or handed over since). */
async function ownerOf(repos: Repositories, b: Building): Promise<FieldOwner> {
  const direct = b.ownerId.startsWith("fo_") ? await fieldOwnerStore(repos).get(b.ownerId) : null;
  const o = direct ?? (await fieldOwnerStore(repos).query({ where: [["buildingIds", "array-contains", b.id]], limit: 1 }))[0];
  if (!o) throw new DomainError("not_found", "This property wasn’t added by the team.");
  return { ...o, listingIds: o.listingIds ?? [], buildingIds: o.buildingIds ?? [] };
}

/** A property the team may still change. */
async function loadOpen(repos: Repositories, id: string) {
  const b = await loadBuilding(repos, id);
  const o = await ownerOf(repos, b);
  if (b.ownerId !== o.id || o.linkedUid) throw new DomainError("conflict", "This property is now in the owner’s own account. Changes are theirs to make.");
  return { b, o };
}

const photosOf = (b: Building): Photo[] => b.photoUrls.filter(Boolean).map((url) => ({ url, path: photoPath(url) }));

/** The property's shared details in the listing form's terms (type, size and rent are each room's own). */
async function inputOf(repos: Repositories, b: Building): Promise<PropertyInput> {
  const idx = await cities(repos);
  const type: PropertyType = b.kind === "PG" ? "pg" : "flat";
  return {
    type,
    sharing: SHARING_BY_TYPE[type][0],
    title: b.name,
    rent: null,
    deposit: null,
    city: cityIn(b.location.city, idx),
    locality: b.location.locality,
    address: [b.location.houseNumber, b.location.landmark].filter((s) => s.trim()).join(", "),
    geo: b.location.latitude != null && b.location.longitude != null ? { lat: b.location.latitude, lng: b.location.longitude } : null,
    photos: photosOf(b),
    availableFor: GENDER.in(b.gender) ?? "anyone",
    whatsapp: "",
    furnishing: FURNISHING.in(b.furnishing),
    food: b.food,
    amenities: b.amenities.flatMap((a) => AMENITY.in(a) ?? []),
    electricity: ELECTRICITY.in(b.electricity),
    availableFrom: null,
    description: b.description,
  };
}

const roomType = (u: Unit): PropertyType => TYPE.in(u.type) ?? "pg";
const roomSharing = (u: Unit): SharingOption => SIZE.in(u.size) ?? SHARING_BY_TYPE[roomType(u)][0];

function roomRow(u: Unit, listing: Property | undefined, now: Date): FieldRoom {
  return {
    id: u.id,
    floor: u.floor,
    number: u.number,
    name: unitName(u),
    type: roomType(u),
    sharing: roomSharing(u),
    rent: u.rent,
    deposit: u.deposit,
    beds: Object.keys(u.beds).length,
    freeBeds: toLetCount(u),
    listing: listing
      ? { id: listing.id, slug: listing.slug ?? null, status: effectiveStatus(listing, now), daysLeft: daysLeft(listing, now), adminBlockReason: listing.adminBlocked ? (listing.adminBlockReason ?? "Blocked") : null }
      : null,
  };
}

async function listingsFor(repos: Repositories, rooms: Unit[]): Promise<Map<string, Property>> {
  const ids = rooms.flatMap((u) => u.listingId ?? []);
  return new Map((ids.length ? await repos.properties.getMany(ids) : []).map((p) => [p.id, p]));
}

function buildingRow(b: Building, o: FieldOwner, rooms: FieldRoom[], verified: boolean, city: string): FieldBuildingRow {
  return {
    id: b.id,
    fieldOwnerId: o.id,
    ownerName: o.name,
    name: b.name,
    kind: b.kind,
    locality: b.location.locality,
    city,
    coverUrl: b.photoUrls[0] ?? null,
    rooms: rooms.length,
    beds: rooms.reduce((n, r) => n + r.beds, 0),
    freeBeds: rooms.reduce((n, r) => n + r.freeBeds, 0),
    onlineRooms: rooms.filter((r) => r.listing?.status === "active" && !r.listing.adminBlockReason).length,
    expiredRooms: rooms.filter((r) => r.freeBeds > 0 && r.listing?.status === "expired").length,
    verified,
    handedOver: b.ownerId !== o.id,
    createdAt: b.createdAt,
  };
}

/** The properties with rooms of these owners, newest first: for the team's lists. */
export async function fieldBuildingRows(repos: Repositories, owners: FieldOwner[]): Promise<FieldBuildingRow[]> {
  const idx = await cities(repos);
  const now = new Date();
  const out: FieldBuildingRow[] = [];
  for (const o of owners) {
    for (const id of o.buildingIds ?? []) {
      const d = await buildings(repos).get(id);
      const b = d ? buildingFromFirestore(id, d) : null;
      if (!b) continue; // deleted since
      const rooms = await unitsOf(repos, id);
      const listings = await listingsFor(repos, rooms);
      const rows = rooms.map((u) => roomRow(u, u.listingId ? listings.get(u.listingId) : undefined, now));
      const verified = (await verifiedIds(repos, [...listings.keys()])).size > 0;
      out.push(buildingRow(b, o, rows, verified, cityIn(b.location.city, idx)));
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export async function getFieldBuilding(repos: Repositories, auth: AuthUser, id: string): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const b = await loadBuilding(repos, id);
  const o = await ownerOf(repos, b);
  const now = new Date();
  const rooms = await unitsOf(repos, id);
  const listings = await listingsFor(repos, rooms);
  // Each live room with its own link name.
  for (const p of listings.values()) if (!p.slug && p.status !== "draft") p.slug = await ensureSlug(repos, p);
  const rows = rooms.map((u) => roomRow(u, u.listingId ? listings.get(u.listingId) : undefined, now));
  const verified = (await verifiedIds(repos, [...listings.keys()])).size > 0;
  const liveRows = rows.filter((r) => r.listing?.status === "active" && !r.listing.adminBlockReason);
  const liveListing = liveRows[0]?.listing ? listings.get(liveRows[0].listing.id) : undefined;
  const floorNumbers = [...new Set([...b.floors.map((f) => f.floor), ...rows.map((r) => r.floor)])].sort((x, y) => x - y);
  const input = await inputOf(repos, b);
  // The property's link is its own, without a room in it.
  const slug = liveListing ? ((await ensureBuildingSlug(repos, b)) ?? liveListing.slug ?? null) : null;
  return {
    building: buildingRow(b, o, rows, verified, input.city),
    owner: ownerRow(o, (await listingsOf(repos, [o])).get(o.id) ?? [], now),
    input,
    floors: floorNumbers.map((floor) => ({ floor, rooms: rows.filter((r) => r.floor === floor) })),
    link: liveListing ? { ...listingRow(liveListing, o, verified, now), slug, title: b.name, rent: Math.min(...liveRows.map((r) => r.rent)) } : null,
  };
}

/* ------------------------------------------------------------ the property */

const KINDS: readonly BuildingKind[] = ["PG", "FLATS"];

/** The shared details, checked as a listing's are (name, place, 3 photos…); a room's own fields are filled in to pass. */
function assertDetails(raw: unknown, kind: BuildingKind, cities: string[]): PropertyInput {
  const type: PropertyType = kind === "PG" ? "pg" : "flat";
  return assertPropertyInput({ ...(raw as Record<string, unknown>), type, sharing: SHARING_BY_TYPE[type][0], rent: 1000, deposit: null, availableFrom: null, whatsapp: "" }, "publish", { cities });
}

async function toBuilding(repos: Repositories, input: PropertyInput, base: Pick<Building, "id" | "ownerId" | "kind" | "floors" | "createdAt"> & Partial<Building>): Promise<Building> {
  const { city, state } = cityOut(input.city, await cities(repos));
  return {
    showWhenFull: false,
    foodMenu: {},
    foodPhotos: {},
    caretakers: {},
    caretakerEmails: [],
    ownerContact: null,
    ownerName: "",
    teamUntil: 0,
    electricityRate: 0,
    ...base,
    name: input.title.trim(),
    location: {
      city,
      state,
      locality: input.locality,
      houseNumber: input.address,
      landmark: "",
      pinCode: base.location?.pinCode ?? "",
      latitude: input.geo?.lat ?? null,
      longitude: input.geo?.lng ?? null,
    },
    gender: GENDER.out(input.availableFor) as Building["gender"],
    photoUrls: input.photos.map((p) => p.url),
    furnishing: input.furnishing ? (FURNISHING.out(input.furnishing) as Building["furnishing"]) : null,
    food: input.food,
    amenities: input.amenities.map((a) => AMENITY.out(a)) as Building["amenities"],
    electricity: input.electricity ? (ELECTRICITY.out(input.electricity) as Building["electricity"]) : null,
    description: input.description.trim(),
  };
}

/** Registers a property for an owner. Body: { ownerId, kind: "PG" | "FLATS", input }. Rooms are added next. */
export async function createFieldBuilding(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const o = await loadOpenOwner(repos, text(body.ownerId, 64));
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind) throw new DomainError("invalid_input", "Choose a PG or a building of flats.");
  const input = assertDetails(body.input, kind, await offeredCities(repos));
  input.photos = await verifyPhotos(o.id, input.photos);
  const now = Date.now();
  const b = await toBuilding(repos, input, { id: newId(), ownerId: o.id, kind, floors: [], createdAt: now });
  await buildings(repos).set(b.id, buildingToFirestore(b));
  await fieldOwnerStore(repos).update(o.id, (cur) =>
    cur ? { next: { ...withoutId(cur as unknown as Raw), buildingIds: [...new Set([...(cur.buildingIds ?? []), b.id])], updatedAt: now } as unknown as Omit<FieldOwner, "id">, result: null } : { result: null },
  );
  await audit(repos, { actorId: auth.uid, action: "field_building.create", targetType: "building", targetId: b.id, before: null, after: { fieldOwnerId: o.id, name: b.name, kind } });
  return getFieldBuilding(repos, auth, b.id);
}

/** Changes the shared details; every room's listing takes them. Body: { input }. */
export async function updateFieldBuilding(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const { b, o } = await loadOpen(repos, id);
  const input = assertDetails(body.input, b.kind, await offeredCities(repos, b.location.city));
  input.photos = await verifyPhotos(o.id, input.photos, photosOf(b));
  const next = await toBuilding(repos, input, b);
  // Merge: fields the Worker and the app keep on the property (tenants, menu) survive.
  await buildings(repos).merge(id, buildingToFirestore(next));
  for (const u of await unitsOf(repos, id)) await syncRoom(repos, auth, o, next, u, {});
  await deleteMedia(photosOf(b).filter((p) => !next.photoUrls.includes(p.url)).map((p) => p.path));
  await audit(repos, { actorId: auth.uid, action: "field_building.update", targetType: "building", targetId: id, before: { name: b.name }, after: { name: next.name } });
  return getFieldBuilding(repos, auth, id);
}

/** Removes the property with its rooms, their listings and photos. */
export async function deleteFieldBuilding(repos: Repositories, auth: AuthUser, id: string): Promise<{ ok: true }> {
  await requireAdmin(repos, auth);
  const { b, o } = await loadOpen(repos, id);
  for (const u of await unitsOf(repos, id)) await removeRoom(repos, auth, o, u);
  await buildings(repos).delete(id);
  await deleteMedia(photosOf(b).map((p) => p.path));
  const now = Date.now();
  await fieldOwnerStore(repos).update(o.id, (cur) =>
    cur ? { next: { ...withoutId(cur as unknown as Raw), buildingIds: (cur.buildingIds ?? []).filter((x) => x !== id), updatedAt: now } as unknown as Omit<FieldOwner, "id">, result: null } : { result: null },
  );
  await audit(repos, { actorId: auth.uid, action: "field_building.delete", targetType: "building", targetId: id, before: { name: b.name }, after: null });
  return { ok: true };
}

/* ------------------------------------------------------- rooms and beds */

/** Beds for a room of this size with `free` of them offered (the first ones, as the app letters them). */
function bedsFor(u: Pick<Unit, "type" | "size">, free: number): Record<string, Bed> {
  return Object.fromEntries(bedKeys(u.type, u.size).map((k, i): [string, Bed] => [k, bed({ toLet: i < free })]));
}

function roomFields(b: Building, body: Record<string, unknown>, current?: Unit) {
  const errors: Record<string, string> = {};
  const type = current ? roomType(current) : (body.type as PropertyType);
  const allowed = KIND_UNIT_TYPES[b.kind].map((c) => TYPE.in(c)).filter((t): t is PropertyType => !!t);
  if (!allowed.includes(type)) errors.type = "Choose the kind of room.";
  const sharing = (body.sharing ?? (current ? roomSharing(current) : undefined)) as SharingOption;
  if (!errors.type && !SHARING_BY_TYPE[type].includes(sharing)) errors.sharing = "Choose the size.";
  const rent = typeof body.rent === "number" ? Math.trunc(body.rent) : (current?.rent ?? 0);
  if (!(rent > 0 && rent <= 10_000_000)) errors.rent = "Enter the monthly rent.";
  const deposit = body.deposit === null || body.deposit === undefined || body.deposit === "" ? (body.deposit === undefined ? (current?.deposit ?? null) : null) : Math.trunc(Number(body.deposit));
  if (deposit !== null && !(deposit >= 0 && deposit <= 10_000_000)) errors.deposit = "That deposit doesn’t look right.";
  const first = Object.values(errors)[0];
  if (first) throw new DomainError("invalid_input", first, errors);
  const size = SIZE.out(sharing);
  const code = TYPE.out(type) as Unit["type"];
  const beds = bedKeys(code, size).length;
  const asked = typeof body.freeBeds === "number" ? Math.trunc(body.freeBeds) : current ? Math.min(toLetCount(current), beds) : beds;
  return { type: code, size, rent, deposit, free: Math.max(0, Math.min(beds, asked)) };
}

/**
 * Makes a room's listing say what the room now is. A room with a free bed is online (a new one
 * is published; a paused or expired one comes back); with none it is paused.
 * Returns the room, with its listing's id when one was just made.
 */
async function syncRoom(repos: Repositories, auth: AuthUser, o: FieldOwner, b: Building, u: Unit, opts: { verified?: boolean; renew?: boolean }): Promise<Unit> {
  const free = toLetCount(u);
  const now = new Date();
  const fields = {
    ...listingFields({ ...(await inputOf(repos, b)), deposit: u.deposit }, o),
    type: roomType(u),
    sharing: roomSharing(u),
    title: `${b.name} · ${unitName(u)}`,
    rent: u.rent,
  };
  const current = u.listingId ? await repos.properties.get(u.listingId) : null;
  if (!current) {
    if (free === 0) return u.listingId ? { ...u, listingId: null } : u;
    const created = await repos.properties.create({
      ownerId: b.ownerId,
      ...fields,
      visitSlots: [],
      status: "active",
      ...newListingWindow(now),
      availabilityConfirmedAt: null,
      viewCount: 0,
      ratingSummary: emptySummary(),
      unitId: u.id,
      availableBeds: free,
      adminBlocked: false,
      adminBlockReason: null,
      featuredUntil: null,
      createdAt: now,
      updatedAt: now,
    });
    await repos.properties.linkUnit(created.id, u.id, free);
    await ensureSlug(repos, created);
    if (opts.verified) await setVerifiedFlag(repos, created.id, true, now.getTime());
    await fieldOwnerStore(repos).update(o.id, (cur) =>
      cur ? { next: { ...withoutId(cur as unknown as Raw), listingIds: [...new Set([...(cur.listingIds ?? []), created.id])] } as unknown as Omit<FieldOwner, "id">, result: null } : { result: null },
    );
    await sendListingEvent(repos, auth, created);
    return { ...u, listingId: created.id };
  }
  const patch: Partial<Property> = { ...fields, updatedAt: now };
  const status = effectiveStatus(current, now);
  if (free === 0) {
    if (current.status === "active") patch.status = "paused";
  } else if (!current.adminBlocked && (status !== "active" || opts.renew) && !(await hiddenIds(repos, [current.id])).size) {
    // Blocked or hidden by the team stays off: only unblocking or showing it again (under Listings) brings it back.
    Object.assign(patch, { status: "active", ...newListingWindow(now) });
  }
  await repos.properties.update(current.id, patch);
  await repos.properties.linkUnit(current.id, u.id, free);
  await sendListingEvent(repos, auth, { ...current, ...patch });
  return u;
}

async function removeRoom(repos: Repositories, auth: AuthUser, o: FieldOwner, u: Unit) {
  if (Object.values(u.beds).some((x) => x.tenancyId)) throw new DomainError("conflict", `${unitName(u)} has a tenant. It can’t be removed here.`);
  if (u.listingId) {
    const p = await repos.properties.get(u.listingId);
    if (p) {
      await repos.properties.delete(p.id);
      await sendListingEvent(repos, auth, p);
    }
    const gone = u.listingId;
    await fieldOwnerStore(repos).update(o.id, (cur) =>
      cur ? { next: { ...withoutId(cur as unknown as Raw), listingIds: (cur.listingIds ?? []).filter((x) => x !== gone) } as unknown as Omit<FieldOwner, "id">, result: null } : { result: null },
    );
  }
  await units(repos).delete(u.id);
}

/** Which of these listings the team has hidden on the website (propertySafety.hidden). */
async function hiddenIds(repos: Repositories, listingIds: string[]): Promise<Set<string>> {
  const rows = listingIds.length ? await repos.docs<{ id: string; hidden?: unknown }>(PATHS.safety).getMany(listingIds) : [];
  return new Set(rows.filter((r) => r.hidden === true).map((r) => r.id));
}

/** Keeps the property's floor plan in step with the rooms that exist. */
async function saveFloors(repos: Repositories, b: Building) {
  const rooms = await unitsOf(repos, b.id);
  const counts = new Map<number, number>();
  for (const u of rooms) counts.set(u.floor, (counts.get(u.floor) ?? 0) + 1);
  await buildings(repos).merge(b.id, { floors: cleanFloors([...counts.entries()].map(([floor, n]) => ({ floor, rooms: n }))) });
}

/**
 * Adds rooms to a floor. Body: { floor, first, count, type, sharing, rent, deposit?, freeBeds?,
 * verified?, verifiedNote? }: `count` rooms numbered on from `first` ("101", 6 → 101…106), all the
 * same size and rent, each with `freeBeds` beds free (all of them when left out). Rooms with a
 * free bed go online. The first rooms get the Verified tick only when `verified` is true, with
 * the note of how the place was confirmed; later rooms follow the property.
 */
export async function addFieldRooms(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const { b, o } = await loadOpen(repos, id);
  const floor = typeof body.floor === "number" ? Math.trunc(body.floor) : NaN;
  if (!(floor >= 0 && floor <= MAX_FLOOR)) throw new DomainError("invalid_input", `Choose a floor from 0 (ground) to ${MAX_FLOOR}.`, { floor: "invalid" });
  const first = text(body.first, 12);
  const count = typeof body.count === "number" ? Math.trunc(body.count) : 1;
  if (!first) throw new DomainError("invalid_input", "Enter the first room number.", { first: "required" });
  if (!(count >= 1 && count <= MAX_ROOMS_PER_FLOOR)) throw new DomainError("invalid_input", `Add 1 to ${MAX_ROOMS_PER_FLOOR} rooms at a time.`, { count: "invalid" });
  const f = roomFields(b, body);
  const existing = await unitsOf(repos, id);
  const numbers = sequenceNumbers(first, count);
  const taken = new Set(existing.map((u) => u.number.trim().toLowerCase()));
  const clash = numbers.find((n) => taken.has(n.trim().toLowerCase()));
  if (clash) throw new DomainError("conflict", `Room ${clash} is already in this property.`, { first: "duplicate" });
  if (existing.length + numbers.length > MAX_ROOMS) throw new DomainError("conflict", `A property holds up to ${MAX_ROOMS} rooms.`);
  if (f.free > 0 && b.photoUrls.length < 3) throw new DomainError("conflict", "The property needs 3 photos before its rooms can go online.");
  // New rooms are verified like the rest of the property; the first ones only when the team says
  // so and how it was confirmed. Checked before any room is written.
  const siblings = existing.flatMap((u) => u.listingId ?? []);
  const verified = siblings.length ? (await verifiedIds(repos, siblings)).size > 0 : body.verified === true;
  const verifiedNote = !siblings.length && verified ? tickNote(body.verifiedNote, "verifiedNote") : null;

  for (const number of numbers) {
    const u: Unit = { id: newId(), ownerId: b.ownerId, buildingId: b.id, floor, number, type: f.type, size: f.size, rent: f.rent, deposit: f.deposit, beds: bedsFor(f, f.free), listingId: null };
    await units(repos).set(u.id, unitToFirestore(u));
    const synced = await syncRoom(repos, auth, o, b, u, { verified });
    if (synced.listingId) await units(repos).merge(u.id, { listingId: synced.listingId });
  }
  await saveFloors(repos, b);
  await audit(repos, { actorId: auth.uid, action: "field_rooms.add", targetType: "building", targetId: id, before: null, after: { floor, numbers, sharing: f.size, rent: f.rent, freeBeds: f.free, verified }, note: verifiedNote });
  return getFieldBuilding(repos, auth, id);
}

async function loadRoom(repos: Repositories, unitId: string) {
  const d = await units(repos).get(unitId);
  const u = d ? unitFromFirestore(unitId, d) : null;
  if (!u) throw new DomainError("not_found", "Room not found.");
  return { u, ...(await loadOpen(repos, u.buildingId)) };
}

/** Changes a room. Body: any of { number, floor, sharing, rent, deposit, freeBeds }. */
export async function updateFieldRoom(repos: Repositories, auth: AuthUser, unitId: string, body: Record<string, unknown>): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const { u, b, o } = await loadRoom(repos, unitId);
  if (Object.values(u.beds).some((x) => x.tenancyId)) throw new DomainError("conflict", `${unitName(u)} has a tenant. It is changed from the owner’s account.`);
  const f = roomFields(b, body, u);
  const number = body.number === undefined ? u.number : text(body.number, 12);
  if (!number) throw new DomainError("invalid_input", "Enter the room number.", { number: "required" });
  const floor = body.floor === undefined ? u.floor : typeof body.floor === "number" ? Math.trunc(body.floor) : NaN;
  if (!(floor >= 0 && floor <= MAX_FLOOR)) throw new DomainError("invalid_input", `Choose a floor from 0 (ground) to ${MAX_FLOOR}.`, { floor: "invalid" });
  if (number.toLowerCase() !== u.number.trim().toLowerCase() && (await unitsOf(repos, b.id)).some((x) => x.id !== u.id && x.number.trim().toLowerCase() === number.toLowerCase())) {
    throw new DomainError("conflict", `Room ${number} is already in this property.`, { number: "duplicate" });
  }
  if (f.free > 0 && b.photoUrls.length < 3) throw new DomainError("conflict", "The property needs 3 photos before its rooms can go online.");
  const next: Unit = { ...u, number, floor, type: f.type, size: f.size, rent: f.rent, deposit: f.deposit, beds: bedsFor(f, f.free) };
  const siblings = (await unitsOf(repos, b.id)).flatMap((x) => x.listingId ?? []);
  // A listing made here follows the property's tick. With no other room online there is nothing
  // to follow: it starts without the tick, which is given from the property with its note.
  const synced = await syncRoom(repos, auth, o, b, next, { verified: siblings.length > 0 && (await verifiedIds(repos, siblings)).size > 0 });
  await units(repos).set(u.id, unitToFirestore(synced));
  await saveFloors(repos, b);
  await audit(repos, { actorId: auth.uid, action: "field_room.update", targetType: "unit", targetId: u.id, before: { number: u.number, rent: u.rent, size: u.size, free: toLetCount(u) }, after: { number, rent: f.rent, size: f.size, free: f.free } });
  return getFieldBuilding(repos, auth, b.id);
}

export async function deleteFieldRoom(repos: Repositories, auth: AuthUser, unitId: string): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const { u, b, o } = await loadRoom(repos, unitId);
  await removeRoom(repos, auth, o, u);
  await saveFloors(repos, b);
  await audit(repos, { actorId: auth.uid, action: "field_room.delete", targetType: "unit", targetId: u.id, before: { number: u.number }, after: null });
  return getFieldBuilding(repos, auth, b.id);
}

/** Removes a whole floor: every room on it. */
export async function deleteFieldFloor(repos: Repositories, auth: AuthUser, id: string, floor: number): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const { b, o } = await loadOpen(repos, id);
  const rooms = (await unitsOf(repos, id)).filter((u) => u.floor === floor);
  for (const u of rooms) await removeRoom(repos, auth, o, u);
  await saveFloors(repos, b);
  await audit(repos, { actorId: auth.uid, action: "field_floor.delete", targetType: "building", targetId: id, before: { floor, rooms: rooms.map((u) => u.number) }, after: null });
  return getFieldBuilding(repos, auth, id);
}

/** Puts every room with a free bed back online. */
export async function repostFieldRooms(repos: Repositories, auth: AuthUser, id: string): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const { b, o } = await loadOpen(repos, id);
  const offered = (await unitsOf(repos, id)).filter((u) => toLetCount(u) > 0);
  // Hidden rooms are skipped (as blocked ones are); with nothing else to repost, say why nothing happened.
  const hidden = await hiddenIds(repos, offered.flatMap((u) => u.listingId ?? []));
  if (offered.length && offered.every((u) => u.listingId && hidden.has(u.listingId))) {
    throw new DomainError("conflict", "Every room with a free bed is hidden on the website. Show them again under Listings first.");
  }
  for (const u of offered) {
    const synced = await syncRoom(repos, auth, o, b, u, { renew: true });
    if (synced.listingId !== u.listingId) await units(repos).merge(u.id, { listingId: synced.listingId });
  }
  await audit(repos, { actorId: auth.uid, action: "field_building.repost", targetType: "building", targetId: id, before: null, after: null });
  return getFieldBuilding(repos, auth, id);
}

/**
 * Gives or removes the "Verified by EasyStay" tick on every room of the property. Body:
 * { verified, note? }: giving it needs the note of how the place was confirmed.
 */
export async function verifyFieldBuilding(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>): Promise<FieldBuildingDetail> {
  await requireAdmin(repos, auth);
  const b = await loadBuilding(repos, id);
  await ownerOf(repos, b);
  const verified = body.verified === true;
  const now = Date.now();
  const listingIds = (await unitsOf(repos, id)).flatMap((u) => u.listingId ?? []);
  // A property reads as verified when any of its rooms is (see getFieldBuilding).
  const was = (await verifiedIds(repos, listingIds)).size > 0;
  const note = verified && !was ? tickNote(body.note) : text(body.note, 300) || null;
  for (const listingId of listingIds) await setVerifiedFlag(repos, listingId, verified, now);
  await audit(repos, { actorId: auth.uid, action: "field_building.verified", targetType: "building", targetId: id, before: { verified: was }, after: { verified }, note });
  return getFieldBuilding(repos, auth, id);
}

/* -------------------------------------------------------------- handover */

/**
 * Hands the owner's properties and rooms to their own account, alongside their listings
 * (`linkFieldOwner` moves those). After this they are the owner's in Manage › Properties.
 */
export async function transferFieldBuildings(repos: Repositories, o: FieldOwner, uid: string): Promise<number> {
  const ids = o.buildingIds ?? [];
  for (const id of ids) {
    const d = await buildings(repos).get(id);
    // Still the team's, or already the owner's from a try that stopped half-way: either way its
    // rooms are looked at again, so none is left behind under the team's record.
    if (!d || (d.ownerId !== o.id && d.ownerId !== uid)) continue;
    const rooms = (await units(repos).query({ where: [["buildingId", "==", id]], limit: MAX_ROOMS + 50 })).filter((u) => u.ownerId === o.id);
    const ops: BatchOp[] = rooms.map((u) => ({ op: "merge", path: "units", id: u.id, data: { ownerId: uid } }));
    if (d.ownerId === o.id) ops.unshift({ op: "merge", path: "buildings", id, data: { ownerId: uid } });
    // One write for a property and its rooms (a property holds fewer rooms than a write does), so they move together.
    for (const part of chunked(ops)) await repos.batch(part);
  }
  return ids.length;
}

/** For the delete guard on an owner: they still have properties with rooms. */
export async function hasFieldBuildings(repos: Repositories, id: string): Promise<boolean> {
  return ((await loadOwner(repos, id)).buildingIds ?? []).length > 0;
}
