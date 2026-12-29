/**
 * What the page of a whole property (a PG or a building of flats) shows: one of its rooms that is
 * online, and what is available in the others by sharing, never by room number. With none online it
 * shows the property itself, so its link and its printed boards never lead nowhere. Used by the
 * website link (slugs.ts) and by QR codes (ops/qr-codes.ts), so both show the same.
 */
import { effectiveStatus } from "@/lib/domain/listing";
import { AMENITY_LABEL, SHARING_LABEL } from "@/lib/domain/catalog";
import { buildingFromFirestore, unitFromFirestore } from "@/lib/manage/mappers";
import { type Building, type Unit, isFull } from "@/lib/manage/models";
import type { PropertySafety } from "@/lib/domain/ops";
import type { Amenity, Gender, Property, SharingOption } from "@/lib/domain/types";
import type { PropertyPlace, RoomOption } from "@/types/api";
import { SIZE } from "../repositories/firestore/schema";
import { PATHS, type Repositories } from "../repositories/types";
import { getCatalog } from "./content";
import { getMeta } from "./ops/guard";
import { type Raw, usersRaw } from "./ops/team-shared";

/** More rooms than a building may have (field-buildings MAX_ROOMS). */
const ROOMS_MAX = 350;

/** The listing to open now (null: none has a public page), whether EasyStay took any of them down, and the ids of those open to seekers now. */
export async function pickOpen(repos: Repositories, listings: Property[]): Promise<{ open: Property | null; stopped: boolean; live: Set<string> }> {
  const safety = listings.length ? await repos.docs<PropertySafety>(PATHS.safety).getMany(listings.map((x) => x.id)) : [];
  const hidden = new Set(safety.filter((x) => x.hidden).map((x) => x.id));
  const stopped = (x: Property) => x.adminBlocked || hidden.has(x.id);
  const now = new Date();
  // A rented room keeps its page ("Sold out"), so a full building still opens. Paused and expired ones have none.
  // A room to let before a rented one, then the lowest rent: the price its card in search starts from.
  const rented = (x: Property) => Number(x.status === "rented");
  const open = listings
    .filter((x) => ["active", "rented"].includes(effectiveStatus(x, now)) && !stopped(x))
    .sort((x, y) => rented(x) - rented(y) || x.rent - y.rent || x.id.localeCompare(y.id))[0];
  const live = new Set(listings.filter((x) => effectiveStatus(x, now) === "active" && !stopped(x)).map((x) => x.id));
  return { open: open ?? null, stopped: listings.some(stopped), live };
}

/** The building each listing is a room of, by listing id; listings that stand alone are left out. */
export async function buildingsOf(repos: Repositories, listings: Pick<Property, "id" | "ownerId" | "unitId">[]): Promise<Map<string, Building>> {
  const rooms = listings.filter((l) => l.unitId);
  if (!rooms.length) return new Map();
  const units = await repos.docs<{ id: string; ownerId?: unknown; buildingId?: unknown }>("units").getMany([...new Set(rooms.map((l) => l.unitId!))]);
  const idOf = new Map(units.flatMap((u) => (typeof u.buildingId === "string" && u.buildingId ? [[u.id, u.buildingId] as const] : [])));
  const docs = idOf.size ? await repos.docs<{ id: string } & Record<string, unknown>>("buildings").getMany([...new Set(idOf.values())]) : [];
  const buildings = new Map(docs.flatMap((d) => buildingFromFirestore(d.id, d) ?? []).map((b) => [b.id, b]));
  return new Map(
    rooms.flatMap((l) => {
      const b = buildings.get(idOf.get(l.unitId!) ?? "");
      return b && b.ownerId === l.ownerId ? [[l.id, b] as const] : [];
    }),
  );
}

export interface WholeProperty {
  building: Building;
  /** The room its page shows by itself; null when none has a page now. */
  open: Property | null;
  /** The rooms open to seekers now, by listing id. */
  live: Set<string>;
  /** EasyStay took one of its listings down. */
  stopped: boolean;
  rooms: RoomOption[];
}

/**
 * A property and its rooms as they are now; null once it is deleted. Building, room and listing must
 * all have the same owner: people edit their own room records, and one naming someone else's
 * building or listing must not open under this property's name.
 */
export async function readWhole(repos: Repositories, buildingId: string): Promise<WholeProperty | null> {
  const [d, all] = await Promise.all([repos.docs<Raw>("buildings").get(buildingId), repos.docs<Raw>("units").query({ where: [["buildingId", "==", buildingId]], limit: ROOMS_MAX })]);
  const building = d ? buildingFromFirestore(buildingId, d) : null;
  if (!building?.ownerId) return null;
  const docs = all.filter((r) => r.ownerId === building.ownerId);
  const ids = [...new Set(docs.flatMap((r) => (typeof r.listingId === "string" && r.listingId ? [r.listingId] : [])))];
  const listings = (ids.length ? await repos.properties.getMany(ids) : []).filter((l) => l.ownerId === building.ownerId && l.status !== "draft");
  const { open, stopped, live } = await pickOpen(repos, listings);
  const byId = new Map(listings.map((l) => [l.id, l]));
  return { building, open, stopped, live, rooms: roomOptions(docs.flatMap((r) => unitFromFirestore(r.id, r) ?? []), byId, live) };
}

/**
 * What is available, one line per sharing (or flat size). A rent only for what can be taken now; for
 * the rest just that it is full or not offered: never a room number, or who lives there.
 */
function roomOptions(units: Unit[], listings: Map<string, Property>, live: Set<string>): RoomOption[] {
  const groups = new Map<SharingOption, { open: Property[]; full: boolean }>();
  for (const u of units) {
    const l = u.listingId ? listings.get(u.listingId) : undefined;
    const open = l && live.has(l.id) ? l : null;
    const sharing = open?.sharing ?? SIZE.in(u.size) ?? l?.sharing;
    if (!sharing) continue;
    const g = groups.get(sharing) ?? { open: [], full: true };
    if (open) g.open.push(open);
    else if (l?.status !== "rented" && !(Object.keys(u.beds).length > 0 && isFull(u))) g.full = false;
    groups.set(sharing, g);
  }
  const order = Object.keys(SHARING_LABEL);
  return [...groups]
    .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([sharing, g]) => {
      const cheapest = g.open.sort((x, y) => x.rent - y.rent || x.id.localeCompare(y.id))[0];
      if (!cheapest) return { sharing, status: g.full ? "full" : "closed", rentFrom: null, rentTo: null, free: null, unit: null, listingId: null };
      const beds = g.open.every((l) => l.type === "pg" && l.availableBeds != null && l.availableBeds > 0);
      return {
        sharing,
        status: "available",
        rentFrom: cheapest.rent,
        rentTo: g.open[g.open.length - 1].rent,
        free: beds ? g.open.reduce((n, l) => n + (l.availableBeds ?? 0), 0) : g.open.length,
        unit: beds ? "bed" : cheapest.type === "flat" ? "flat" : "room",
        listingId: cheapest.id,
      };
    });
}

const PHOTOS_MAX = 10;
const WHO: Record<Gender, string> = { male: "Men only", female: "Women only", anyone: "Open to all" };
const factsOf = (gender: Gender, food: boolean, amenities: Amenity[]) => [WHO[gender], ...(food ? ["Food included"] : []), ...amenities.map((a) => AMENITY_LABEL[a])];
const placeName = (locality: string, city: string) => [locality, city].filter(Boolean).join(", ");

/** Whether EasyStay has suspended this owner or blocked their owner tools ("fo_…": added by the team, no account yet). */
async function ownerStopped(repos: Repositories, uid: string): Promise<boolean> {
  if (!uid || uid.startsWith("fo_")) return false;
  const [meta, user] = await Promise.all([getMeta(repos, uid), usersRaw(repos).get(uid)]);
  return meta.banned || meta.ownerBlocked || user?.role === "blocked";
}

/** The property itself, to show while no room of it has a page. Null when EasyStay took a listing of it, or its owner, down. */
export async function restingBuilding(repos: Repositories, w: Pick<WholeProperty, "building" | "stopped" | "rooms">): Promise<PropertyPlace | null> {
  const b = w.building;
  if (w.stopped || (await ownerStopped(repos, b.ownerId))) return null;
  const cities = (await getCatalog(repos).catch(() => null))?.cities ?? [];
  const city = cities.find((c) => c.name === b.location.city)?.label ?? b.location.city;
  const facts = factsOf(b.gender.toLowerCase() as Gender, b.food, b.amenities.map((x) => x.toLowerCase() as Amenity));
  return { id: b.id, name: b.name, place: placeName(b.location.locality, city), city, photos: b.photoUrls.slice(0, PHOTOS_MAX), facts, rooms: w.rooms };
}

/** The same for a listing that stands alone. */
export async function restingListing(repos: Repositories, p: Property, stopped: boolean): Promise<PropertyPlace | null> {
  if (stopped || (await ownerStopped(repos, p.ownerId))) return null;
  const { locality, city } = p.location;
  return { id: p.id, name: p.title, place: placeName(locality, city), city, photos: p.photos.slice(0, PHOTOS_MAX).map((x) => x.url), facts: factsOf(p.availableFor, p.food, p.amenities), rooms: [] };
}
