/**
 * Website link names. Every published listing gets one readable name ("sunrise-pg-kukatpally-hyderabad")
 * the first time the website's server needs it, and keeps it for good: the owner puts the link on
 * Google Maps and on printed boards, so it must survive a new title, a repost and a handover.
 *
 * `listingSlugs/{slug}` (server-only) says which listing a name opens, and is what a link is
 * resolved with. The copy on the listing (`properties/{id}.slug`) only saves a read when building
 * links: it is never trusted to resolve one, since the listing's owner can write to that document.
 */
import { SLUG_RE, slugBase } from "@/lib/domain/slug";
import type { Property } from "@/lib/domain/types";
import { PATHS, type Repositories } from "../repositories/types";

interface SlugDoc {
  id: string;
  propertyId: string;
  createdAt: number;
}

const store = (repos: Repositories) => repos.docs<SlugDoc>(PATHS.listingSlugs);
/** Names tried before giving up ("name", "name-2", … "name-40"): far more same-named places than one area has. */
const MAX_TRIES = 40;

/**
 * The listing's link name, giving it one if it has none. Null for a draft (nobody can open it)
 * and, should the name not be saved, on failure: the caller then links by id, which still works.
 */
export async function ensureSlug(repos: Repositories, p: Property): Promise<string | null> {
  if (p.slug) return p.slug;
  if (p.status === "draft") return null;
  try {
    const slugs = store(repos);
    // The app may rewrite a listing without the copy: the name it already has is still its own.
    let slug: string | null = (await slugs.query({ where: [["propertyId", "==", p.id]], limit: 1 }))[0]?.id ?? null;
    const base = slugBase({ title: p.title, locality: p.location.locality, city: p.location.city });
    for (let n = 1; !slug && n <= MAX_TRIES; n++) {
      const candidate = n === 1 ? base : `${base}-${n}`;
      // `create` is atomic: two listings can never be given the same name.
      if (await slugs.create(candidate, { propertyId: p.id, createdAt: Date.now() })) slug = candidate;
    }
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

/**
 * What /properties/{param} opens: `param` is a link name or, on older links and printed codes, a
 * listing id. `slug` is the name the page should be shown under (null: leave the link as it is).
 */
export async function resolveListing(repos: Repositories, param: string): Promise<{ id: string; slug: string | null } | null> {
  if (!param || param.length > 120) return null;
  if (SLUG_RE.test(param)) {
    const named = await store(repos).get(param);
    if (named) return { id: named.propertyId, slug: param };
  }
  // Only the listing's id, name and place are needed: no read of its private contact.
  const p = await repos.properties.getPublic(param);
  if (!p) return null;
  // Its own name, as the registry has it: the copy on the listing is not proof.
  const own = p.slug ? await store(repos).get(p.slug) : null;
  return { id: p.id, slug: own?.propertyId === p.id ? own.id : await ensureSlug(repos, { ...p, slug: null }) };
}
