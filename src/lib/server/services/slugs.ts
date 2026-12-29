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
 * and the name opens whichever of its rooms is online. It is the link on the property's boards,
 * QR codes and Google Maps profile. Each room keeps its own name too.
 */
import { SLUG_RE, slugBase } from "@/lib/domain/slug";
import type { Property } from "@/lib/domain/types";
import type { Building } from "@/lib/manage/models";
import { PATHS, type Repositories } from "../repositories/types";
import { getCatalog } from "./content";
import { pickOpen, roomListings } from "./property-page";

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
 * The listing's link name, giving it one if it has none. Null for a draft (nobody can open it)
 * and, should the name not be saved, on failure: the caller then links by id, which still works.
 */
export async function ensureSlug(repos: Repositories, p: Property): Promise<string | null> {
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
  return Promise.all(items.map(async (p) => (p.slug || p.status === "draft" ? p : { ...p, slug: await ensureSlug(repos, p) })));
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

export interface Resolved {
  /** The listing whose page to show. */
  id: string;
  /** The name the page is shown under (null: leave the link as it is). */
  slug: string | null;
  /** The link is the whole property's, and the listing is just the room that stands for it now. */
  whole: boolean;
}

/**
 * What /properties/{param} opens: `param` is a link name or, on older links and printed codes, a
 * listing id. With no room online, a property's name opens a room's page as it is ("not available").
 */
export async function resolveListing(repos: Repositories, param: string): Promise<Resolved | null> {
  if (!param || param.length > 120) return null;
  if (SLUG_RE.test(param)) {
    const named = await store(repos).get(param);
    if (named?.buildingId) {
      const listings = (await roomListings(repos, named.buildingId)).filter((x) => x.status !== "draft");
      const listing = (await pickOpen(repos, listings)).open ?? listings.sort((x, y) => x.id.localeCompare(y.id))[0];
      return listing ? { id: listing.id, slug: param, whole: true } : null;
    }
    if (named?.propertyId) return { id: named.propertyId, slug: param, whole: false };
  }
  // Only the listing's id, name and place are needed: no read of its private contact.
  const p = await repos.properties.getPublic(param);
  if (!p) return null;
  // Its own name, as the registry has it: the copy on the listing is not proof.
  const own = p.slug ? await store(repos).get(p.slug) : null;
  return { id: p.id, slug: own?.propertyId === p.id ? own.id : await ensureSlug(repos, { ...p, slug: null }), whole: false };
}
