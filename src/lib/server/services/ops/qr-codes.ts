/**
 * QR codes for To-Let boards: `qrCodes/{code}` (server-only) says which property easystay.in/qr/{code}
 * opens. The property's website link is separate, and a printed code outlives any change to it.
 *
 * Two ways a code comes to be:
 *  - "batch": a super admin makes blank codes and prints them, and any admin assigns each to a property
 *    once its board is up. Only a super admin takes one off again. Scanned before that, it says it isn't set up yet.
 *  - "property": made for one property the first time the team opens its To-Let board. It is on
 *    printed boards, so it is never taken off the property.
 *
 * Owners never make codes: they see the one assigned to their property (`assignedQr`).
 *
 * A code opens a building (PG or flats) or a single listing. For a building it opens whichever
 * room is online at the time of the scan: that page shows the whole property. With none online the
 * scan shows the property itself (`QrPlace`), so a printed board never leads nowhere.
 */
import { randomInt, randomUUID } from "node:crypto";
import { DomainError } from "@/lib/domain/errors";
import { AMENITY_LABEL } from "@/lib/domain/catalog";
import { effectiveStatus } from "@/lib/domain/listing";
import type { PropertySafety } from "@/lib/domain/ops";
import { QR_ALPHABET, QR_BATCH_MAX, QR_CODE_LENGTH, parseQrCode, qrPath } from "@/lib/domain/qr";
import { listingPath } from "@/lib/domain/slug";
import type { Amenity, Gender, Property } from "@/lib/domain/types";
import { buildingFromFirestore, unitFromFirestore } from "@/lib/manage/mappers";
import type { Building } from "@/lib/manage/models";
import { absoluteUrl } from "@/lib/seo";
import type { QrBatch, QrDetail, QrLink, QrList, QrProperty, QrPropertyList, QrRow, QrTarget } from "@/types/api";
import type { AuthUser } from "../../auth";
import { PATHS, type Repositories } from "../../repositories/types";
import { getCatalog } from "../content";
import { ensureSlug, resolveListing } from "../slugs";
import { requireSuperAdmin } from "./admin-team";
import { type FieldOwner, isFieldOwnerId } from "./field";
import { assertActive, audit, getMeta, requireAdmin } from "./guard";
import { type Raw, propertiesRaw, str, text, usersRaw } from "./team-shared";

/** `qrCodes/{code}`. Times are epoch ms. */
interface QrDoc {
  id: string;
  source: "batch" | "property";
  /** The codes made together, to print them together. */
  batch: string | null;
  label: string;
  createdBy: string;
  createdAt: number;
  target: QrTarget | null;
  /** "building:{id}" or "listing:{id}": the target as one value, to find a property's codes by. */
  targetKey: string | null;
  assignedBy: string | null;
  assignedAt: number | null;
}

const LIST_MAX = 500;
const PROPERTIES_MAX = 1000;
/** More rooms than a building may have (field-buildings MAX_ROOMS). */
const ROOMS_MAX = 350;

const store = (repos: Repositories) => repos.docs<QrDoc>(PATHS.qrCodes);
const buildings = (repos: Repositories) => repos.docs<Raw>("buildings");
const units = (repos: Repositories) => repos.docs<Raw>("units");
const keyOf = (t: QrTarget) => `${t.kind}:${t.id}`;
const urlOf = (code: string) => absoluteUrl(qrPath(code));
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const newCode = () => Array.from({ length: QR_CODE_LENGTH }, () => QR_ALPHABET[randomInt(QR_ALPHABET.length)]).join("");

/** Stores a new code. `create` refuses one that exists, so a printed code can never be made twice. */
async function mint(repos: Repositories, data: Omit<QrDoc, "id">): Promise<QrDoc> {
  for (let n = 0; n < 5; n++) {
    const id = newCode();
    if (await store(repos).create(id, data)) return { id, ...data };
  }
  throw new Error("[qr] no free code found");
}

async function load(repos: Repositories, raw: string): Promise<QrDoc> {
  const code = parseQrCode(raw);
  const d = code ? await store(repos).get(code) : null;
  if (!d) throw new DomainError("not_found", "This isn’t an EasyStay QR code. Check the code printed under it.");
  return d;
}

/* ------------------------------------------------------------ properties */

const place = (locality: string, city: string) => [locality, city].filter(Boolean).join(", ");

/** The properties behind these targets, by key. One deleted since is left out. */
async function describe(repos: Repositories, targets: QrTarget[]): Promise<Map<string, QrProperty>> {
  const ids = (kind: QrTarget["kind"]) => [...new Set(targets.filter((t) => t.kind === kind).map((t) => t.id))];
  const [b, l] = await Promise.all([buildings(repos).getMany(ids("building")), repos.properties.getMany(ids("listing"))]);
  const rows = [
    ...b.flatMap((d) => buildingFromFirestore(d.id, d) ?? []).map((x) => ({ kind: "building" as const, id: x.id, name: x.name, place: place(x.location.locality, x.location.city), ownerId: x.ownerId })),
    ...l.map((p) => ({ kind: "listing" as const, id: p.id, name: p.title, place: place(p.location.locality, p.location.city), ownerId: p.ownerId })),
  ];
  return new Map((await withOwners(repos, rows)).map((p) => [keyOf(p), p]));
}

async function withOwners(repos: Repositories, rows: (Omit<QrProperty, "ownerName" | "team"> & { ownerId: string })[]): Promise<QrProperty[]> {
  const ids = [...new Set(rows.map((r) => r.ownerId).filter(Boolean))];
  const [team, users] = await Promise.all([
    repos.docs<FieldOwner>(PATHS.fieldOwners).getMany(ids.filter(isFieldOwnerId)),
    usersRaw(repos).getMany(ids.filter((id) => !isFieldOwnerId(id))),
  ]);
  const names = new Map<string, string | null>([...team.map((o) => [o.id, o.name] as const), ...users.map((u) => [u.id, str(u.name)] as const)]);
  return rows.map(({ ownerId, ...r }) => ({ ...r, ownerName: names.get(ownerId) ?? null, team: isFieldOwnerId(ownerId) }));
}

/** What a listing's code opens: the building when the listing is one of its rooms, else the listing itself. */
async function targetOf(repos: Repositories, p: Property): Promise<QrTarget> {
  const d = p.unitId ? await units(repos).get(p.unitId) : null;
  const buildingId = d ? unitFromFirestore(d.id, d)?.buildingId : null;
  return buildingId ? { kind: "building", id: buildingId } : { kind: "listing", id: p.id };
}

/** The target in a request, checked to exist and to be something seekers can open once it is online. */
async function readTarget(repos: Repositories, body: Record<string, unknown>): Promise<QrTarget> {
  const id = text(body.id, 128);
  if (ID_RE.test(id)) {
    if (body.kind === "building") {
      const d = await buildings(repos).get(id);
      if (d && buildingFromFirestore(id, d)) return { kind: "building", id };
    } else if (body.kind === "listing") {
      const p = await repos.properties.get(id);
      if (p && p.status !== "draft") return targetOf(repos, p);
    }
  }
  throw new DomainError("not_found", "That property no longer exists. Choose another one.");
}

/**
 * The properties a code can be assigned to. `find`: a property's website link or id, for one
 * that is past the end of the list.
 */
export async function qrProperties(repos: Repositories, auth: AuthUser, find: string | null): Promise<QrPropertyList> {
  await requireAdmin(repos, auth);
  const wanted = text(find, 300);
  if (wanted) {
    const param = decodeSafe(/\/properties\/([^/?#]+)/.exec(wanted)?.[1] ?? wanted);
    if (!ID_RE.test(param)) return { items: [], capped: false };
    const found = await resolveListing(repos, param);
    const p = found ? await repos.properties.get(found.id) : null;
    const target: QrTarget | null = p ? (p.status === "draft" ? null : await targetOf(repos, p)) : { kind: "building", id: param };
    return { items: target ? [...(await describe(repos, [target])).values()] : [], capped: false };
  }
  const [b, l] = await Promise.all([
    buildings(repos).query({ limit: PROPERTIES_MAX }),
    propertiesRaw(repos).query({ orderBy: ["publishedAt", "desc"], limit: PROPERTIES_MAX }),
  ]);
  const rows = [
    ...b.flatMap((d) => buildingFromFirestore(d.id, d) ?? []).map((x) => ({ kind: "building" as const, id: x.id, name: x.name, place: place(x.location.locality, x.location.city), ownerId: x.ownerId })),
    // A room of a building is reached through the building.
    ...l.filter((p) => !p.unitId).map((p) => ({ kind: "listing" as const, id: p.id, name: str(p.name) ?? "Listing", place: place(str(p.locality) ?? "", str(p.city) ?? ""), ownerId: str(p.ownerId) ?? "" })),
  ];
  const items = (await withOwners(repos, rows)).sort((x, y) => x.name.localeCompare(y.name));
  return { items, capped: b.length === PROPERTIES_MAX || l.length === PROPERTIES_MAX };
}

function decodeSafe(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return "";
  }
}

/* ---------------------------------------------------------- the console */

const row = (d: QrDoc, properties: Map<string, QrProperty>): QrRow => ({
  code: d.id,
  url: urlOf(d.id),
  source: d.source,
  batch: d.batch,
  label: d.label,
  createdAt: d.createdAt,
  assignedAt: d.assignedAt,
  target: d.target,
  property: d.target ? (properties.get(keyOf(d.target)) ?? null) : null,
});

/** Makes blank codes to print. Body: { count, label? }. */
export async function createQrBatch(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<QrBatch> {
  await requireSuperAdmin(repos, auth);
  const count = typeof body.count === "number" ? body.count : NaN;
  if (!Number.isInteger(count) || count < 1 || count > QR_BATCH_MAX) {
    throw new DomainError("invalid_input", `Make 1 to ${QR_BATCH_MAX} codes at a time.`, { count: "invalid" });
  }
  const batch = randomUUID().replace(/-/g, "").slice(0, 20);
  const label = text(body.label, 60);
  const data: Omit<QrDoc, "id"> = { source: "batch", batch, label, createdBy: auth.uid, createdAt: Date.now(), target: null, targetKey: null, assignedBy: null, assignedAt: null };
  const made = await Promise.all(Array.from({ length: count }, () => mint(repos, data)));
  await audit(repos, { actorId: auth.uid, action: "qr.create", targetType: "qrBatch", targetId: batch, before: null, after: { count, label } });
  return { batch, codes: made.map((d) => d.id) };
}

/** Every code, newest first, or the codes of one batch. */
export async function listQrCodes(repos: Repositories, auth: AuthUser, batch: string | null): Promise<QrList> {
  await requireSuperAdmin(repos, auth);
  const docs = batch
    ? await store(repos).query({ where: [["batch", "==", batch]], limit: QR_BATCH_MAX })
    : await store(repos).query({ orderBy: ["createdAt", "desc"], limit: LIST_MAX });
  const properties = await describe(repos, docs.flatMap((d) => d.target ?? []));
  return { items: docs.map((d) => row(d, properties)), capped: !batch && docs.length === LIST_MAX };
}

export async function getQrCode(repos: Repositories, auth: AuthUser, code: string): Promise<QrDetail> {
  await requireAdmin(repos, auth);
  const d = await load(repos, code);
  const [properties, path] = await Promise.all([describe(repos, d.target ? [d.target] : []), d.target ? findPage(repos, d.target).then((f) => f.path) : null]);
  return { ...row(d, properties), opens: path ? absoluteUrl(path) : null };
}

/** Points a blank code at a property. Body: { kind: "building" | "listing", id }. */
export async function assignQrCode(repos: Repositories, auth: AuthUser, raw: string, body: Record<string, unknown>): Promise<QrDetail> {
  await requireAdmin(repos, auth);
  const { id: code } = await load(repos, raw);
  const target = await readTarget(repos, body);
  const targetKey = keyOf(target);
  // In one transaction: of two people assigning the same board, the second is told, not overwritten.
  const outcome = await store(repos).update<"done" | "same" | "taken" | "gone">(code, (cur) => {
    if (!cur) return { result: "gone" };
    if (cur.targetKey) return { result: cur.targetKey === targetKey ? "same" : "taken" };
    const { id: _id, ...rest } = cur;
    void _id;
    return { next: { ...rest, target, targetKey, assignedBy: auth.uid, assignedAt: Date.now() }, result: "done" };
  });
  if (outcome === "gone") throw new DomainError("not_found", "This QR code no longer exists.");
  if (outcome === "taken") throw new DomainError("conflict", "This QR code is already assigned to another property. Unassign it first.");
  if (outcome === "done") await audit(repos, { actorId: auth.uid, action: "qr.assign", targetType: "qrCode", targetId: code, before: null, after: target });
  return getQrCode(repos, auth, code);
}

/** Makes a printed code blank again, for a board that moved to another property. */
export async function unassignQrCode(repos: Repositories, auth: AuthUser, raw: string): Promise<QrDetail> {
  await requireSuperAdmin(repos, auth);
  const d = await load(repos, raw);
  if (d.source === "property") throw new DomainError("conflict", "This code was made for its property and is on its printed boards. It can’t be moved.");
  if (d.target) {
    await store(repos).merge(d.id, { target: null, targetKey: null, assignedBy: null, assignedAt: null });
    await audit(repos, { actorId: auth.uid, action: "qr.unassign", targetType: "qrCode", targetId: d.id, before: d.target, after: null });
  }
  return getQrCode(repos, auth, d.id);
}

/* ----------------------------------------------------- a property's own code */

/** The code made for this property, made now if it has none. */
async function propertyCode(repos: Repositories, auth: AuthUser, p: Property): Promise<QrLink> {
  const target = await targetOf(repos, p);
  const targetKey = keyOf(target);
  // Only its own: a batch code assigned to it can be moved to another property later.
  const mine = (await store(repos).query({ where: [["targetKey", "==", targetKey]], limit: 200 })).filter((d) => d.source === "property");
  const first = mine.sort((a, b) => a.createdAt - b.createdAt)[0];
  if (first) return { code: first.id, url: urlOf(first.id) };
  const now = Date.now();
  const made = await mint(repos, { source: "property", batch: null, label: "", createdBy: auth.uid, createdAt: now, target, targetKey, assignedBy: auth.uid, assignedAt: now });
  await audit(repos, { actorId: auth.uid, action: "qr.property", targetType: "qrCode", targetId: made.id, before: null, after: target });
  return { code: made.id, url: urlOf(made.id) };
}

/**
 * The code on a property, for its owner or a caretaker to see; null when it has none. It only
 * reads: owners don't make codes. A code assigned by hand is the one on the gate, so it is shown
 * before the one made for a To-Let board.
 */
export async function assignedQr(repos: Repositories, auth: AuthUser, of: { kind: unknown; id: unknown }): Promise<{ qr: QrLink | null }> {
  await assertActive(repos, auth);
  const id = text(of.id, 128);
  const missing = new DomainError("not_found", "Property not found.");
  if (!ID_RE.test(id)) throw missing;
  let target: QrTarget;
  if (of.kind === "building") {
    const d = await buildings(repos).get(id);
    const caretaker = (d?.members as Record<string, unknown> | undefined)?.[auth.uid] === "caretaker";
    if (!d || (d.ownerId !== auth.uid && !caretaker)) throw missing;
    target = { kind: "building", id };
  } else {
    const p = of.kind === "listing" ? await repos.properties.get(id) : null;
    if (!p || p.ownerId !== auth.uid) throw missing;
    target = await targetOf(repos, p);
  }
  const codes = await store(repos).query({ where: [["targetKey", "==", keyOf(target)]], limit: 200 });
  const latest = (source: QrDoc["source"]) => codes.filter((d) => d.source === source).sort((a, b) => (b.assignedAt ?? 0) - (a.assignedAt ?? 0))[0];
  const d = latest("batch") ?? latest("property");
  return { qr: d ? { code: d.id, url: urlOf(d.id) } : null };
}

/** For a To-Let board the team prints. Body: { listingId }. */
export async function teamPropertyQr(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<QrLink> {
  await requireAdmin(repos, auth);
  const id = text(body.listingId, 128);
  const p = ID_RE.test(id) ? await repos.properties.get(id) : null;
  if (!p || p.status === "draft") throw new DomainError("not_found", "Listing not found.");
  return propertyCode(repos, auth, p);
}

/* -------------------------------------------------------------- a scan */

/** What a scan shows of a property with nothing online: what it is and where, never a number, rent or street address. */
export interface QrPlace {
  id: string;
  name: string;
  /** "Madhapur, Hyderabad". */
  place: string;
  /** The city as search knows it. */
  city: string;
  photos: string[];
  /** "Women only", "Food included", "Wi-Fi", … */
  facts: string[];
}

interface Found {
  /** The page it opens now: null when it is deleted or has no public page at the moment. */
  path: string | null;
  /** With no page to open: the property itself. Null when it is deleted, or EasyStay has blocked it. */
  about: QrPlace | null;
}
const NOTHING: Found = { path: null, about: null };

const PHOTOS_MAX = 10;
const WHO: Record<Gender, string> = { male: "Men only", female: "Women only", anyone: "Open to all" };
const factsOf = (gender: Gender, food: boolean, amenities: Amenity[]) => [WHO[gender], ...(food ? ["Food included"] : []), ...amenities.map((a) => AMENITY_LABEL[a])];

/** Whether EasyStay has suspended this owner or blocked their owner tools. */
async function ownerStopped(repos: Repositories, uid: string): Promise<boolean> {
  if (!uid || isFieldOwnerId(uid)) return false;
  const [meta, user] = await Promise.all([getMeta(repos, uid), usersRaw(repos).get(uid)]);
  return meta.banned || meta.ownerBlocked || user?.role === "blocked";
}

async function findPage(repos: Repositories, t: QrTarget): Promise<Found> {
  let listings: Property[];
  let building: Building | null = null;
  if (t.kind === "listing") {
    const p = await repos.properties.get(t.id);
    listings = p && p.status !== "draft" ? [p] : [];
    if (!listings.length) return NOTHING;
  } else {
    const [d, rooms] = await Promise.all([buildings(repos).get(t.id), units(repos).query({ where: [["buildingId", "==", t.id]], limit: ROOMS_MAX })]);
    building = d ? buildingFromFirestore(t.id, d) : null;
    const ids = rooms.flatMap((r) => unitFromFirestore(r.id, r)?.listingId ?? []);
    listings = ids.length ? await repos.properties.getMany(ids) : [];
  }
  const safety = listings.length ? await repos.docs<PropertySafety>(PATHS.safety).getMany(listings.map((x) => x.id)) : [];
  const hidden = new Set(safety.filter((x) => x.hidden).map((x) => x.id));
  const stopped = (x: Property) => x.adminBlocked || hidden.has(x.id);
  const now = new Date();
  // A rented room keeps its page ("Sold out"), so a full building still opens. Paused and expired ones have none.
  // A room to let before a rented one, and always the same room while it stays so: scans don't hop between links.
  const rented = (x: Property) => Number(x.status === "rented");
  const open = listings
    .filter((x) => ["active", "rented"].includes(effectiveStatus(x, now)) && !stopped(x))
    .sort((x, y) => rented(x) - rented(y) || x.id.localeCompare(y.id))[0];
  if (open) return { path: listingPath({ id: open.id, slug: await ensureSlug(repos, open) }), about: null };

  // Nothing to open. A property any of whose listings EasyStay took down isn't shown another way.
  const of = building ?? (t.kind === "listing" ? listings[0] : null);
  if (!of || listings.some(stopped) || (await ownerStopped(repos, of.ownerId))) return NOTHING;
  if (building) {
    const { location: l } = building;
    const cities = (await getCatalog(repos).catch(() => null))?.cities ?? [];
    const city = cities.find((c) => c.name === l.city)?.label ?? l.city;
    const gender = building.gender.toLowerCase() as Gender;
    const amenities = building.amenities.map((x) => x.toLowerCase() as Amenity);
    return { path: null, about: { id: building.id, name: building.name, place: place(l.locality, city), city, photos: building.photoUrls.slice(0, PHOTOS_MAX), facts: factsOf(gender, building.food, amenities) } };
  }
  const p = listings[0];
  const { locality, city } = p.location;
  return { path: null, about: { id: p.id, name: p.title, place: place(locality, city), city, photos: p.photos.slice(0, PHOTOS_MAX).map((x) => x.url), facts: factsOf(p.availableFor, p.food, p.amenities) } };
}

export type QrScan =
  | { status: "open"; path: string }
  /** The property is there, with no room online. */
  | { status: "resting"; property: QrPlace }
  | { status: "blank"; code: string }
  | { status: "closed" }
  | { status: "unknown" };

/** What a scanned code does, for anyone. */
export async function scanQrCode(repos: Repositories, raw: string): Promise<QrScan> {
  const code = parseQrCode(raw);
  const d = code ? await store(repos).get(code) : null;
  if (!d) return { status: "unknown" };
  if (!d.target) return { status: "blank", code: d.id };
  const { path, about } = await findPage(repos, d.target);
  if (path) return { status: "open", path };
  return about ? { status: "resting", property: about } : { status: "closed" };
}
