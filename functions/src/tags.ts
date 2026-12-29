/**
 * Which cache tags of the website a Firestore write changes. Pure, so the website's tests check
 * every tag here against what POST /api/cache/invalidate accepts (src/lib/server/cache.ts).
 *
 *   listings:city:{city}  the live listings of one city behind home, search and its landing pages
 *   listings:any          the lists read for every city at once
 *   listings              every list of listings, of one city or of all (a city renamed)
 *   listing:{id}          one listing's page (the listing, its contact buttons, its safety facts)
 *   owner:{uid}           an owner as shown on their listings (name, join date, their listings' stats)
 *   ratings:{id}          one listing's public ratings
 *   catalog               cities, home sections, welcome cards, greetings
 *   safety                every listing's safety facts (badges on cards, the Women-First filter)
 *
 * A change to a listing expires the lists of the city it is in (and of the city it left), not
 * every city's: the website keeps one list per city, tagged with the city's name as listings
 * store it.
 */

export type Data = Record<string, unknown> | undefined;

/** What was written, by the trigger it came through. */
export type Write =
  | { kind: "property"; id: string }
  | { kind: "propertyPrivate"; id: string }
  | { kind: "user"; id: string }
  | { kind: "review"; id: string }
  | { kind: "safety"; id: string }
  | { kind: "city"; id: string }
  | { kind: "content"; id: string };

/** Same as the website's TAG_PATTERN; a tag with any other id is left to the cache's fallback lifetime. */
export const TAG_PATTERN = /^(?:listings|listings:any|listings:city:[a-z0-9-]{1,64}|catalog|safety|(?:listing|owner|ratings):[A-Za-z0-9_-]{1,128})$/;

/**
 * A city's name as a tag can carry it. The same function as the website's `cityTagSlug`
 * (src/lib/server/cache.ts): the website's tests compare the two. Empty when the name has no
 * a-z or 0-9 in it.
 */
export function cityTagSlug(city: unknown): string {
  if (typeof city !== "string") return "";
  return city.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
}

/** The tag of one city's lists; for a city no tag can carry, the tag of every list. */
function listingsIn(city: unknown): string {
  const slug = cityTagSlug(city);
  return slug ? `listings:city:${slug}` : "listings";
}

/** The status of a listing that is on the lists: the website reads only these. */
const LIVE = "ACTIVE";

/**
 * The same notice for a website deployed before the city tags, which refuses a request that has
 * a tag it doesn't know: the city tags become `listings`, the one tag it has for lists. Null
 * when the tags have none of the new ones, so there is nothing different to send.
 */
export function forOlderSite(tags: string[]): string[] | null {
  const isNew = (t: string) => t.startsWith("listings:");
  if (!tags.some(isNew)) return null;
  return [...new Set(tags.map((t) => (isNew(t) ? "listings" : t)))];
}

/** View counters, bumped on every page view; nothing cached shows them. */
const PROPERTY_COUNTERS = new Set(["totalViews", "periodViews", "dailyViews"]);

/** User fields an owner block shows: the name and the join date (sign-in time stands in for it). */
const USER_SHOWN = ["name", "createdAt"];

/** JSON with object keys sorted, so equal data compares equal however Firestore orders a map. */
function stable(v: unknown): string {
  return JSON.stringify(v ?? null, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x,
  );
}

/** Whether any field other than `skip` differs, including fields added or removed. */
function changedExcept(before: Data, after: Data, skip: Set<string>): boolean {
  if (!before || !after) return before !== after;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) if (!skip.has(k) && stable(before[k]) !== stable(after[k])) return true;
  return false;
}

function changedIn(before: Data, after: Data, fields: string[]): boolean {
  if (!before || !after) return before !== after;
  return fields.some((k) => stable(before[k]) !== stable(after[k]));
}

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/** Besides the counters, what marking a listing expired may touch. */
const SETTLE_FIELDS = new Set([...PROPERTY_COUNTERS, "status", "updatedAt"]);

/**
 * A live listing already past its date being marked expired (by the website when its owner opens
 * their list, or by the Worker). The website works out "expired" from `expiresAt` after every
 * cached read, so the listing left every page when its date passed: nothing cached changes.
 */
function settledExpiry(before: Data, after: Data, now: number): boolean {
  if (!before || !after || before.status !== "ACTIVE" || after.status !== "EXPIRED") return false;
  const expiresAt = after.expiresAt;
  return typeof expiresAt === "number" && expiresAt > 0 && expiresAt <= now && !changedExcept(before, after, SETTLE_FIELDS);
}

export function tagsFor(w: Write, before: Data, after: Data, now = Date.now()): string[] {
  const tags: string[] = [];
  switch (w.kind) {
    case "property":
      if (!changedExcept(before, after, PROPERTY_COUNTERS) || settledExpiry(before, after, now)) break;
      // Only a live listing is on a list, so one that is live neither before nor after changes
      // none. Otherwise: the lists of the city it was in and of the city it is in now.
      if (before?.status === LIVE || after?.status === LIVE) {
        tags.push("listings:any");
        for (const doc of [before, after]) if (doc) tags.push(listingsIn(doc.city));
      }
      tags.push(`listing:${w.id}`);
      for (const uid of [str(before?.ownerId), str(after?.ownerId)]) if (uid) tags.push(`owner:${uid}`);
      break;
    case "propertyPrivate":
      // properties/{id}/private/contact: which contact buttons the page shows.
      if (changedExcept(before, after, new Set())) tags.push(`listing:${w.id}`);
      break;
    case "user": {
      const fields = after?.createdAt === undefined && before?.createdAt === undefined ? [...USER_SHOWN, "lastSignInAt"] : USER_SHOWN;
      if (changedIn(before, after, fields)) tags.push(`owner:${w.id}`);
      break;
    }
    case "review":
      if (!changedExcept(before, after, new Set())) break;
      for (const pid of [str(before?.propertyId), str(after?.propertyId)]) if (pid) tags.push(`ratings:${pid}`);
      break;
    case "safety":
      if (changedExcept(before, after, new Set())) tags.push(`listing:${w.id}`, "safety");
      break;
    case "city":
      // City names are written into every listing the website reads: every city's lists go.
      if (changedExcept(before, after, new Set())) tags.push("catalog", "listings");
      break;
    case "content":
      if (changedExcept(before, after, new Set())) tags.push("catalog");
      break;
  }
  return [...new Set(tags)].filter((t) => TAG_PATTERN.test(t));
}
