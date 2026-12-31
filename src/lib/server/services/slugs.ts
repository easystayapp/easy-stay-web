/**
 * Website link names. Every published listing gets one readable name ("sunrise-pg-kukatpally-hyderabad")
 * the first time the website's server needs it, and keeps it for good: the owner puts the link on
 * Google Maps and on printed boards, so it must survive a new title, a repost and a handover.
 *
 * `listingSlugs/{slug}` (server-only) says which listing a name opens, and is what a link is
 * resolved with. The copy on the listing (`properties/{id}.slug`) only saves a read when building
 * links: it is never trusted to resolve one, since the listing's owner can write to that document.
 *
 * A property with rooms (`buildings/{id}`) has a name of its own, without a room in it
 * ("sunrise-pg-kukatpally-hyderabad", not "…-room-103-…"): the registry entry holds `buildingId`,
 * and the name opens whichever of its rooms is online. It is the only name its page is shown under:
 * a room has none of its own and is linked to by id, which moves to the property's name (with
 * `?option={listing id}` when it isn't the room that name opens by itself). Names rooms were given
 * before ("…-room-103-…") stay in the registry and move there too.
 */
import { SLUG_RE, slugBase } from "@/lib/domain/slug";
import type { Property } from "@/lib/domain/types";
import type { Building } from "@/lib/manage/models";
import { cachedRead, TAGS } from "../cache";
import { PATHS, type Repositories } from "../repositories/types";
import { getCatalog } from "./content";
import { type WholeProperty, buildingsOf, readWhole } from "./property-page";

/** Opens one listing or a whole building: exactly one of the two ids is set. */
interface SlugDoc {
  id: string;
  propertyId?: string;
  buildingId?: string;
  createdAt: number;
}

const store = (repos: Repositories) => repos.docs<SlugDoc>(PATHS.listingSlugs);
/** Names tried before giving up ("name", "name-2", … "name-40"): far more same-named places than one area has. */
const MAX_TRIES = 40;
/** Values one Firestore `in` filter takes. */
const IN_MAX = 30;

/** Takes the first free name for `of`; null when every one tried is taken. */
async function claim(repos: Repositories, of: { propertyId: string } | { buildingId: string }, base: string): Promise<string | null> {
  for (let n = 1; n <= MAX_TRIES; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    // `create` is atomic: two places can never be given the same name.
    if (await store(repos).create(candidate, { ...of, createdAt: Date.now() })) return candidate;
  }
  return null;
}

/**
 * The listing's link name, giving it one if it has none. Null for a room (see above), a draft (nobody can open it)
 * and, should the name not be saved, on failure: the caller then links by id, which still works.
 */
export async function ensureSlug(repos: Repositories, p: Property): Promise<string | null> {
  if (p.unitId) return null;
  if (p.slug) return p.slug;
  if (p.status === "draft") return null;
  try {
    // The app may rewrite a listing without the copy: the name it already has is still its own.
    const known = (await store(repos).query({ where: [["propertyId", "==", p.id]], limit: 1 }))[0]?.id;
    const slug = known ?? (await claim(repos, { propertyId: p.id }, slugBase({ title: p.title, locality: p.location.locality, city: p.location.city })));
    if (!slug) return null;
    await repos.properties.setSlug(p.id, slug);
    return slug;
  } catch (e) {
    console.error("[slugs] could not name listing", p.id, e);
    return null;
  }
}

/** The listings with their link names filled in (given now where missing). */
export async function withSlugs<T extends Property>(repos: Repositories, items: T[]): Promise<T[]> {
  return Promise.all(items.map(async (p) => ({ ...p, slug: await ensureSlug(repos, p) ?? (p.unitId ? null : p.slug) })));
}

type Named = Pick<Building, "id" | "name" | "location">;

/**
 * The buildings' link names by building id, giving one to each that has none. A building that
 * couldn't be named is left out: the caller then links to one of its rooms.
 */
export async function buildingSlugs(repos: Repositories, buildings: Named[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!buildings.length) return out;
  try {
    const ids = buildings.map((b) => b.id);
    const parts = Array.from({ length: Math.ceil(ids.length / IN_MAX) }, (_, i) => ids.slice(i * IN_MAX, (i + 1) * IN_MAX));
    const found = (await Promise.all(parts.map((part) => store(repos).query({ where: [["buildingId", "in", part]] })))).flat();
    // Should two requests have named it at once, the older name is the one shown; both open it.
    for (const d of found.sort((x, y) => x.createdAt - y.createdAt || x.id.localeCompare(y.id))) if (d.buildingId && !out.has(d.buildingId)) out.set(d.buildingId, d.id);
    const unnamed = buildings.filter((b) => !out.has(b.id));
    if (!unnamed.length) return out;
    const { cities } = await getCatalog(repos);
    for (const b of unnamed) {
      // Buildings store the city as the app names it; links use the website's name for it.
      const city = cities.find((c) => c.name === b.location.city)?.label ?? b.location.city;
      const slug = await claim(repos, { buildingId: b.id }, slugBase({ title: b.name, locality: b.location.locality, city }));
      if (slug) out.set(b.id, slug);
    }
  } catch (e) {
    console.error("[slugs] could not name buildings", e);
  }
  return out;
}

export const ensureBuildingSlug = async (repos: Repositories, b: Named): Promise<string | null> => (await buildingSlugs(repos, [b])).get(b.id) ?? null;

/** The name of the property each listing is a room of, by listing id; listings that stand alone are left out. */
export async function roomSlugs(repos: Repositories, listings: Pick<Property, "id" | "ownerId" | "unitId">[]): Promise<Map<string, string>> {
  const of = await buildingsOf(repos, listings);
  const slugs = await buildingSlugs(repos, [...new Map([...of.values()].map((b) => [b.id, b])).values()]);
  return new Map([...of].flatMap(([id, b]) => (slugs.has(b.id) ? [[id, slugs.get(b.id)!] as const] : [])));
}

/**
 * `roomSlugs` for the cards of a list, which every search builds: each room's answer is kept in the
 * shared cache, and those not there yet are read together. Never fails: a room left out is linked
 * to by id, which still opens its property (one redirect later).
 */
export async function cardSlugs(repos: Repositories, listings: Pick<Property, "id" | "ownerId" | "unitId">[]): Promise<Map<string, string>> {
  const rooms = listings.filter((l) => l.unitId);
  let read: Promise<Map<string, string>> | null = null;
  try {
    const found = await Promise.all(
      rooms.map(async ({ id }) => {
        const slug = await cachedRead({ key: ["room-slug", "v1", id], tags: [TAGS.listing(id)], revalidate: 3600 }, async () => (await (read ??= roomSlugs(repos, rooms))).get(id) ?? null);
        return slug ? [[id, slug] as const] : [];
      }),
    );
    return new Map(found.flat());
  } catch (e) {
    console.error("[slugs] could not name the rooms of a list", e);
    return new Map();
  }
}

export interface Resolved {
  /** The listing whose page to show. Null: the property has no room with a page now, so it is shown itself. */
  id: string | null;
  /** The name the page is shown under (null: leave the link as it is). */
  slug: string | null;
  /** The property the name is for, when the listing is one of its rooms. */
  whole: WholeProperty | null;
  /** Set when `slug` alone would open another room now: the page's address then says which, by listing id. */
  option: string | null;
}

/**
 * What /properties/{param} opens: `param` is a link name or, on older links and printed codes, a
 * listing id; `option` is the room asked for by a property's name. A room that isn't open to seekers
 * any more (paused, rented, taken off) leads to its property, with whatever is available there.
 */
export async function resolveListing(repos: Repositories, param: string, option: string | null = null): Promise<Resolved | null> {
  if (!param || param.length > 120) return null;
  if (SLUG_RE.test(param)) {
    const named = await store(repos).get(param);
    if (named?.buildingId) return openRoom(repos, named.buildingId, param, option);
    if (named?.propertyId) {
      // A room's name from before properties had their own: on to the property's.
      const p = await repos.properties.getPublic(named.propertyId);
      return (p && (await asRoom(repos, p))) ?? { id: named.propertyId, slug: param, whole: null, option: null };
    }
  }
  // Only the listing's id, name and place are needed: no read of its private contact.
  const p = await repos.properties.getPublic(param);
  if (!p) return null;
  if (p.unitId) return (await asRoom(repos, p)) ?? { id: p.id, slug: null, whole: null, option: null };
  // Its own name, as the registry has it: the copy on the listing is not proof.
  const own = p.slug ? await store(repos).get(p.slug) : null;
  return { id: p.id, slug: own?.propertyId === p.id ? own.id : await ensureSlug(repos, { ...p, slug: null }), whole: null, option: null };
}

/** What a building's name opens: the room asked for while it is open, or the one that stands for it now. */
async function openRoom(repos: Repositories, buildingId: string, slug: string, wanted: string | null): Promise<Resolved | null> {
  const whole = await readWhole(repos, buildingId);
  if (!whole) return null;
  const main = whole.open?.id ?? null;
  const option = wanted && wanted !== main && whole.live.has(wanted) ? wanted : null;
  return { id: option ?? main, slug, whole, option };
}

/** A room's listing under its property's name; null when it isn't a building's room, or that couldn't be named. */
async function asRoom(repos: Repositories, p: Property): Promise<Resolved | null> {
  const b = (await buildingsOf(repos, [p])).get(p.id);
  const slug = b && (await ensureBuildingSlug(repos, b));
  return slug ? openRoom(repos, b.id, slug, p.id) : null;
}
