import type {
  TopOwner,
  EditableProperty,
  FeaturedStay,
  HomeFeed,
  OwnerListingsResponse,
  PropertyDetail,
  PropertyStats,
  ReminderItem,
  SearchResponse,
  SimilarStaysResponse,
  Suggestion,
} from "@/types/api";
import { createHash } from "node:crypto";
import { DomainError } from "@/lib/domain/errors";
import { DAY_MS, limit } from "../rate-limit";
import { assertActive, requireVerifiedEmail } from "./ops/guard";
import { assertNotHidden, cardsWithSafety, womenFirstIds } from "./ops/verification";
import { normalizeIndianMobile } from "@/lib/domain/format";
import {
  applyListingAction,
  daysLeft,
  effectiveStatus,
  isPubliclyVisible,
  LISTING_ACTIONS,
  listingReminders,
  newListingWindow,
  type ListingAction,
} from "@/lib/domain/listing";
import { emptySummary } from "@/lib/domain/rating";
import {
  emptyFilters,
  inCity,
  matchesFilters,
  normalizeText,
  PAGE_SIZE,
  pickFeatured,
  sortProperties,
  TYPE_PLURAL,
  type SearchFilters,
} from "@/lib/domain/search";
import { MIN_RATINGS_TO_SHOW, PROPERTY_TYPE_LABEL } from "@/lib/domain/catalog";
import { firstName, formatRupees } from "@/lib/domain/format";
import { dayKey, lastDayKeys, parseDayKey, utcDayKey } from "@/lib/domain/time";
import type { ListingStatus, Property, PropertyType, User } from "@/lib/domain/types";
import { assertPropertyInput, type PropertyInput } from "@/lib/domain/validation";
import type { AuthUser } from "../auth";
import { PATHS, type Repositories } from "../repositories";
import { safetyBadge, type PropertySafety } from "@/lib/domain/ops";
import { cachedRead, TAGS } from "../cache";
import { deleteMedia, verifyPhotos } from "./media";
import { getCatalog, popularIn, spellingsOf } from "./content";
import { sendListingEvent } from "./events";
import { collapseRooms, propertyName } from "@/lib/domain/rooms";
import { listingPath } from "@/lib/domain/slug";
import { cardSlugs, ensureBuildingSlug, ensureSlug, withSlugs } from "./slugs";
import { buildingsOf } from "./property-page";
import { blockReason, factorAverages, toDetail, toEditable, toInput, toOwnerListing } from "./mappers";
import { requireOwner } from "./users";

/** How many of a city's newest live listings search, featured, suggestions and top owners pick from. */
export const CANDIDATE_LIMIT = 500;

/* -------------------------------------------------------------- public */

export async function searchProperties(repos: Repositories, filters: SearchFilters): Promise<SearchResponse> {
  const now = new Date();
  const [candidates, womenFirst] = await Promise.all([
    // The city's own newest listings: other cities' newer ones don't count against the limit.
    spellingsOf(repos, filters.city).then((spellings) => repos.properties.findCandidates(filters, CANDIDATE_LIMIT, spellings)),
    filters.womenFirst ? womenFirstIds(repos) : null,
  ]);
  const from = filters.userLat != null && filters.userLng != null ? { lat: filters.userLat, lng: filters.userLng } : null;
  // One result per property: the rooms that match share a card, placed where the best of them sorts.
  const { items: matched, rooms } = collapseRooms(
    sortProperties(
      candidates.filter((p) => matchesFilters(p, filters, now) && (!womenFirst || womenFirst.has(p.id))),
      filters.sort,
      from,
    ),
  );
  const pageCount = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  const page = Math.min(filters.page, pageCount);
  return {
    items: await cardsWithSafety(repos, matched.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), rooms),
    total: matched.length,
    page,
    pageCount,
  };
}

/**
 * The live listings of one city, read by the city's spellings. The city is matched here as well:
 * an adapter may still return every city's listings (see `findCandidates`).
 */
async function liveInCity(repos: Repositories, city: string, now: Date, q = ""): Promise<Property[]> {
  const candidates = await repos.properties.findCandidates({ ...emptyFilters(city), q }, CANDIDATE_LIMIT, await spellingsOf(repos, city));
  return candidates.filter((p) => isPubliclyVisible(p, now) && inCity(p, city));
}

/** Top-rated stays in a city, mixed across PG / room / flat (home carousel). */
export async function featuredProperties(repos: Repositories, city: string, n = 5): Promise<FeaturedStay[]> {
  const now = new Date();
  const visible = await liveInCity(repos, city, now);
  // A property appears once, however many of its rooms are online.
  const { items, rooms } = collapseRooms(sortProperties(visible, "top_rated"));
  return cardsWithSafety(repos, pickFeatured(items, n), rooms);
}

/** Everything the home page lists for a city, in one answer (all of it from the same cached read of the city). */
export async function homeFeed(repos: Repositories, city: string): Promise<HomeFeed> {
  const [latest, rated, owners, featured] = await Promise.all([
    searchProperties(repos, emptyFilters(city)),
    searchProperties(repos, { ...emptyFilters(city), sort: "top_rated" }),
    topOwners(repos, city),
    featuredProperties(repos, city),
  ]);
  return {
    // Whole rows of the home page's grid, three cards each.
    latest: latest.items.slice(0, 9),
    topRated: rated.items.filter((p) => p.rating.count >= MIN_RATINGS_TO_SHOW && (p.rating.average ?? 0) >= 4).slice(0, 3),
    owners,
    featured,
  };
}

/** How many others a locality must have for "More stays" to stay within it. */
const SIMILAR_MIN = 3;

/** Other stays in a listing's locality, then in the rest of its city when the locality has too few. */
export async function similarStays(repos: Repositories, { id, city, locality }: { id: string; city: string; locality: string }): Promise<SimilarStaysResponse> {
  const others = async (q: string) => (await searchProperties(repos, { ...emptyFilters(city), q })).items.filter((x) => x.id !== id);
  const here = await others(locality);
  if (here.length >= SIMILAR_MIN) return { items: here.slice(0, 10), area: locality };
  const known = new Set(here.map((x) => x.id));
  return { items: [...here, ...(await others("")).filter((x) => !known.has(x.id))].slice(0, 10), area: city };
}

export async function searchSuggestions(repos: Repositories, q: string, city: string): Promise<Suggestion[]> {
  const tokens = normalizeText(q);
  if (!tokens.length || tokens.join("").length < 2) return [];
  const matchesQ = (text: string) => {
    const words = normalizeText(text);
    return tokens.every((t) => words.some((w) => w.startsWith(t)));
  };

  const visible = await liveInCity(repos, city, new Date(), q);
  const counts = new Map<string, Set<PropertyType>>();
  for (const p of visible) {
    if (!matchesQ(p.location.locality)) continue;
    const set = counts.get(p.location.locality) ?? new Set();
    set.add(p.type);
    counts.set(p.location.locality, set);
  }
  for (const l of await popularIn(repos, city)) if (matchesQ(l) && !counts.has(l)) counts.set(l, new Set());

  const out: Suggestion[] = [];
  const localities = [...counts.keys()].slice(0, 3);
  for (const l of localities) out.push({ kind: "locality", label: l, sub: `Locality · ${city}`, query: { q: l } });

  // Listings whose name matches ("Sunrise PG", "SLVS hostel").
  for (const p of collapseRooms(visible.filter((p) => matchesQ(propertyName(p)))).items.slice(0, 3)) {
    out.push({
      kind: "property",
      label: propertyName(p),
      sub: `${PROPERTY_TYPE_LABEL[p.type]} · ${p.location.locality} · ${formatRupees(p.rent)}/mo`,
      query: { q: propertyName(p) },
      href: listingPath(p),
      imageUrl: p.photos[0]?.url ?? null,
    });
  }

  const top = localities[0];
  if (top) {
    const types = counts.get(top)!;
    for (const t of (types.size ? [...types] : (["pg", "flat"] as PropertyType[])).slice(0, 3)) {
      const noun = TYPE_PLURAL[t];
      out.push({ kind: "type", label: `${noun} in ${top}`, sub: `Property type · ${PROPERTY_TYPE_LABEL[t]}`, query: { q: top, type: t } });
    }
  }
  return out.slice(0, 9);
}

/** Whether EasyStay hid this listing (`propertySafety.hidden`): then only its owner may see or use it. */
export async function isHiddenListing(repos: Repositories, id: string): Promise<boolean> {
  return (await repos.docs<PropertySafety>(PATHS.safety).get(id))?.hidden === true;
}

async function loadProperty(repos: Repositories, id: string): Promise<Property> {
  const p = await repos.properties.get(id);
  if (!p) throw new DomainError("not_found", "This property no longer exists.");
  return p;
}

/** Fallback lifetime of a cached listing page, in case an invalidation is lost. */
const DETAIL_REVALIDATE_S = 3600;
/** The same for the listing itself (rent, status): the most a page may lag behind when an invalidation is lost. */
const LISTING_REVALIDATE_S = 300;

/** What a listing page shows of the listing, the same for every visitor except its owner. */
interface ListingPart {
  /** Contact numbers removed: they are never shown on the page and never stored in the cache. */
  property: Property;
  safety: PropertySafety | null;
}

/** What a listing page shows of its owner. */
interface OwnerPart {
  owner: Pick<User, "displayName" | "createdAt"> | null;
  /** The owner's listings, as much as the stats need. */
  listings: Pick<Property, "status" | "expiresAt" | "adminBlocked" | "ratingSummary">[];
}

async function readListingPart(repos: Repositories, id: string): Promise<ListingPart | null> {
  const [p, safety] = await Promise.all([repos.properties.get(id), repos.docs<PropertySafety>(PATHS.safety).get(id)]);
  if (!p) return null;
  return { property: { ...p, contact: { phone: "", whatsapp: null, method: p.contact.method } }, safety };
}

async function readOwnerPart(repos: Repositories, ownerId: string): Promise<OwnerPart> {
  const [user, theirs] = await Promise.all([repos.users.get(ownerId), repos.properties.listByOwner(ownerId)]);
  // A listing the team added for an owner with no account yet: their name is on the team's record.
  const added = !user && ownerId.startsWith("fo_") ? await repos.docs<{ id: string; name?: string; createdAt?: number }>(PATHS.fieldOwners).get(ownerId) : null;
  const owner = user ?? (added?.name ? { displayName: added.name, createdAt: new Date(added.createdAt ?? Date.now()) } : null);
  return {
    owner: owner && { displayName: owner.displayName, createdAt: owner.createdAt },
    listings: theirs.map(({ status, expiresAt, adminBlocked, ratingSummary }) => ({ status, expiresAt, adminBlocked, ratingSummary })),
  };
}

/** Both parts through the shared cache (tags `listing:{id}` and `owner:{uid}`). */
async function cachedListingPart(repos: Repositories, id: string) {
  return cachedRead({ key: ["listing", "v2", id], tags: [TAGS.listing(id)], revalidate: LISTING_REVALIDATE_S, neverStale: true }, () => readListingPart(repos, id));
}
async function cachedOwnerPart(repos: Repositories, ownerId: string) {
  return cachedRead({ key: ["owner", "v1", ownerId], tags: [TAGS.owner(ownerId)], revalidate: DETAIL_REVALIDATE_S }, () =>
    readOwnerPart(repos, ownerId),
  );
}

/** Why nobody but its owner may open this listing now; null when anyone may. */
function closedReason({ property: p, safety }: ListingPart, now: Date): string | null {
  // Rented listings stay viewable (shown as "Sold out") so saved and shared links still explain themselves.
  // Blocked listings are never shown to anyone but their owner.
  if (p.adminBlocked || (!isPubliclyVisible(p, now) && p.status !== "rented")) return "This property is no longer available. It may have been rented or expired.";
  // Nor is a listing EasyStay hid, whatever its status (hiding pauses it, but the app can change that).
  return safety?.hidden ? "This property is no longer available." : null;
}

export async function getPropertyDetail(
  repos: Repositories,
  id: string,
  auth: AuthUser | null,
): Promise<PropertyDetail> {
  // Visitors get the shared copy. The owner always reads Firestore: they see their own edits,
  // drafts and blocks at once, and their copy is never shared.
  let part = await cachedListingPart(repos, id);
  const isOwner = !!part && auth?.uid === part.property.ownerId;
  const now = new Date();
  // Nobody is turned away on the word of the shared copy: it may be from before the listing was put
  // (back) online, when search already shows it. Firestore has the last word.
  if (isOwner || !part || closedReason(part, now)) part = await readListingPart(repos, id);
  if (!part) throw new DomainError("not_found", "This property no longer exists.");
  const { property: p, safety: rawSafety } = part;

  const closed = isOwner ? null : closedReason(part, now);
  if (closed) throw new DomainError("not_found", closed);
  const { owner, listings } = isOwner ? await readOwnerPart(repos, p.ownerId) : await cachedOwnerPart(repos, p.ownerId);
  const live = listings.filter((x) => isPubliclyVisible(x, now));
  const { sum, count } = ownerScore(live.length ? live : [p]);
  return toDetail(p, owner, auth?.uid ?? null, {
    ownerRating: count ? Math.round((sum / count) * 10) / 10 : null,
    ratingCount: count,
    listings: live.length,
  }, safetyBadge(rawSafety, now.getTime()), now);
}

/**
 * How many views of one listing a day are counted from one network address when the viewers
 * aren't signed in. The device id comes from the browser, so a script can send a new one each
 * time; the address is the one thing it can't make up. Well above what a shared mobile network
 * or an office sends to a single listing in a day.
 */
export const ANON_VIEWS_PER_ADDRESS = 20;

/**
 * One view per person (or device) per day; owners viewing their own listing don't count.
 * `address` is the caller's network address, when the server knows it: it caps views counted for
 * people who aren't signed in (see ANON_VIEWS_PER_ADDRESS), and only a hash of it is kept.
 */
export async function recordView(
  repos: Repositories,
  id: string,
  auth: AuthUser | null,
  deviceId: unknown,
  address: string | null = null,
): Promise<{ counted: boolean }> {
  let viewer: string;
  if (auth) viewer = `u:${auth.uid}`;
  else if (typeof deviceId === "string" && /^[A-Za-z0-9-]{8,64}$/.test(deviceId)) viewer = `d:${deviceId}`;
  else return { counted: false };
  // The number isn't needed to count a view: no read of the private contact.
  const p = await repos.properties.getPublic(id);
  if (!p) throw new DomainError("not_found", "This property no longer exists.");
  if (!isPubliclyVisible(p) || auth?.uid === p.ownerId) return { counted: false };
  if (await isHiddenListing(repos, p.id)) return { counted: false };
  if (!auth && address && !(await anonViewAllowed(repos, p.id, address))) return { counted: false };
  const now = new Date();
  // One view a person a day (their day, IST); the count itself goes under the UTC day, as the app's does.
  return { counted: await repos.views.recordUnique(p.id, viewer, dayKey(now), now) };
}

/** Counts one anonymous view of `propertyId` from `address` today; false once the day's cap is reached. */
async function anonViewAllowed(repos: Repositories, propertyId: string, address: string): Promise<boolean> {
  const from = createHash("sha256").update(address).digest("hex").slice(0, 24);
  try {
    return (await limit(repos, `views:${propertyId}:${from}`, ANON_VIEWS_PER_ADDRESS, DAY_MS)).ok;
  } catch (err) {
    // A counter problem must not stop real views being counted.
    console.error("[views] could not check the address cap:", err);
    return true;
  }
}

/* --------------------------------------------------------------- owner */

async function loadOwned(repos: Repositories, auth: AuthUser, id: string) {
  const owner = await requireOwner(repos, auth);
  const p = await loadProperty(repos, id);
  if (p.ownerId !== auth.uid) throw new DomainError("forbidden", "You can only manage your own listings.");
  return { owner, p };
}

export const MANAGED_IN_APP = "This listing follows a room you manage. Change it from the room’s page under Manage properties, or in the app.";
export const BLOCKED_PREFIX = "Blocked by EasyStay: ";
/** Actions that would bring a listing back in front of seekers. */
const REVIVING_ACTIONS: readonly ListingAction[] = ["publish", "resume", "repost"];

/**
 * An owned listing the website may change. Listings with a `unitId` belong to
 * a room in the app's Manage tab: their status and beds move with the room in
 * one transaction there, so changing them here alone would break availability.
 */
async function loadChangeable(repos: Repositories, auth: AuthUser, id: string) {
  const found = await loadOwned(repos, auth, id);
  if (found.p.unitId) throw new DomainError("conflict", MANAGED_IN_APP);
  return found;
}

function buildFields(input: PropertyInput, owner: User & { owner: NonNullable<User["owner"]> }) {
  return {
    type: input.type,
    sharing: input.sharing,
    title: input.title,
    rent: input.rent ?? 0,
    deposit: input.deposit,
    location: { city: input.city, locality: input.locality, address: input.address, geo: input.geo },
    photos: input.photos,
    availableFor: input.availableFor,
    contact: {
      phone: owner.owner.contactPhone,
      whatsapp: input.whatsapp ? normalizeIndianMobile(input.whatsapp) : null,
      method: owner.owner.contactMethod,
    },
    // Visit times are set once in owner settings (web or app) and copied onto every listing.
    visitSlots: owner.owner.visitSlots,
    furnishing: input.furnishing,
    food: input.food,
    amenities: input.amenities,
    electricity: input.electricity,
    availableFrom: input.availableFrom ? parseDayKey(input.availableFrom) : null,
    description: input.description,
  } satisfies Partial<Property>;
}

/**
 * The cities a listing may be in: the catalog's active ones, by label. Read through the shared
 * cache (no database read on a hit); if it can't be read, the list is empty and the city is
 * simply not checked. `keep`: the city a listing is in now, which it may keep after that city is
 * taken off the list. The owner's form and the team's forms (services/ops) share this rule.
 */
export async function offeredCities(repos: Repositories, keep?: string | null): Promise<string[]> {
  const catalog = await getCatalog(repos).catch(() => null);
  const offered = catalog?.cities.map((c) => c.label) ?? [];
  return offered.length && keep ? [...offered, keep] : offered;
}

export async function createProperty(
  repos: Repositories,
  auth: AuthUser,
  body: unknown,
  publish: boolean,
): Promise<EditableProperty> {
  const owner = await requireOwner(repos, auth);
  await assertActive(repos, auth);
  requireVerifiedEmail(auth);
  const input = assertPropertyInput(body, publish ? "publish" : "draft", { cities: await offeredCities(repos) });
  input.photos = await verifyPhotos(auth.uid, input.photos);
  const now = new Date();
  const p = await repos.properties.create({
    ownerId: auth.uid,
    ...buildFields(input, owner),
    status: publish ? "active" : "draft",
    ...(publish ? newListingWindow(now) : { publishedAt: null, expiresAt: null }),
    availabilityConfirmedAt: null,
    viewCount: 0,
    ratingSummary: emptySummary(),
    unitId: null,
    availableBeds: null,
    adminBlocked: false,
    adminBlockReason: null,
    featuredUntil: null,
    createdAt: now,
    updatedAt: now,
  });
  if (publish) await sendListingEvent(repos, auth, p);
  return toEditable({ ...p, slug: await ensureSlug(repos, p) }, now);
}

export async function getEditableProperty(repos: Repositories, auth: AuthUser, id: string): Promise<EditableProperty> {
  const { p } = await loadChangeable(repos, auth, id);
  return toEditable({ ...p, slug: await ensureSlug(repos, p) });
}

export async function updateProperty(
  repos: Repositories,
  auth: AuthUser,
  id: string,
  body: unknown,
): Promise<EditableProperty> {
  const { owner, p } = await loadChangeable(repos, auth, id);
  // A listing keeps its current city even when that city is no longer offered.
  const cities = await offeredCities(repos, p.location.city);
  const input = assertPropertyInput(body, p.status === "draft" ? "draft" : "publish", { cities });
  input.photos = await verifyPhotos(auth.uid, input.photos, p.photos);
  const fields = buildFields(input, owner);
  const now = new Date();
  await repos.properties.update(id, { ...fields, updatedAt: now });
  const kept = new Set(input.photos.map((x) => x.path));
  await deleteMedia(p.photos.map((x) => x.path).filter((path) => !kept.has(path)));
  if (p.status !== "draft") await sendListingEvent(repos, auth, { ...p, ...fields });
  return toEditable({ ...p, ...fields, updatedAt: now });
}

export async function deleteProperty(repos: Repositories, auth: AuthUser, id: string): Promise<void> {
  const { p } = await loadChangeable(repos, auth, id);
  await repos.properties.delete(id); // listing and its private contact, in one batch
  await deleteMedia(p.photos.map((x) => x.path));
  if (p.status !== "draft") await sendListingEvent(repos, auth, p);
}

export async function applyAction(
  repos: Repositories,
  auth: AuthUser,
  id: string,
  action: unknown,
): Promise<EditableProperty> {
  if (!LISTING_ACTIONS.includes(action as ListingAction)) {
    throw new DomainError("invalid_input", "Unknown action.");
  }
  const { p } = await loadChangeable(repos, auth, id);
  if (p.adminBlocked && REVIVING_ACTIONS.includes(action as ListingAction)) {
    throw new DomainError("forbidden", BLOCKED_PREFIX + blockReason(p));
  }
  await assertActive(repos, auth);
  // An admin-hidden listing can't be brought back by its owner.
  if (action !== "pause" && action !== "mark_rented") await assertNotHidden(repos, id);
  const now = new Date();
  if (action === "publish") {
    // A draft must be complete before going live.
    assertPropertyInput(toInput(p), "publish");
  }
  const patch = applyListingAction(p, action as ListingAction, now);
  await repos.properties.update(id, { ...patch, updatedAt: now });
  const next = { ...p, ...patch, updatedAt: now };
  if (next.status !== "draft") await sendListingEvent(repos, auth, next);
  return toEditable(next, now);
}

/**
 * Persists the derived `expired` status so stored data stays truthful (app-managed listings are
 * left to the app). `items` may be a moment old, and this runs on a read: the adapter checks
 * again on what is stored, in one transaction, so a repost made meanwhile is never undone. Best
 * effort: the list is shown the same whether or not the write goes through.
 */
async function settleExpired(repos: Repositories, items: Property[], now: Date) {
  const stale = items.filter((p) => !p.unitId && p.status === "active" && effectiveStatus(p, now) === "expired");
  const done = await Promise.allSettled(stale.map((p) => repos.properties.expireIfDue(p.id, now)));
  for (const [i, r] of done.entries()) if (r.status === "rejected") console.error("[listings] could not mark expired", stale[i].id, r.reason);
}

export async function listOwnerListings(repos: Repositories, auth: AuthUser): Promise<OwnerListingsResponse> {
  const owner = await requireOwner(repos, auth);
  const now = new Date();
  const items = await repos.properties.listByOwner(auth.uid);
  await settleExpired(repos, items, now);

  const counts: OwnerListingsResponse["counts"] = { total: items.length, draft: 0, active: 0, paused: 0, rented: 0, expired: 0 };
  for (const p of items) counts[effectiveStatus(p, now)] += 1;

  const order: Record<ListingStatus, number> = { active: 0, draft: 1, paused: 2, expired: 3, rented: 4 };
  const sorted = [...items].sort(
    (a, b) =>
      order[effectiveStatus(a, now)] - order[effectiveStatus(b, now)] ||
      b.updatedAt.getTime() - a.updatedAt.getTime(),
  );

  // The most urgent pre-expiry reminder becomes the dashboard banner.
  let reminder: ReminderItem | null = null;
  if (owner.owner.notify.expiryReminders) {
    const due = items
      .filter((p) => !p.unitId && effectiveStatus(p, now) === "active")
      .flatMap((p) => listingReminders(p, now).map((r) => ({ r, p })))
      .sort((a, b) => a.r.daysLeft - b.r.daysLeft || (a.p.expiresAt!.getTime() - b.p.expiresAt!.getTime()));
    if (due[0]) {
      const { r, p } = due[0];
      reminder = {
        id: r.id,
        kind: r.kind,
        propertyId: p.id,
        propertyTitle: p.title,
        at: r.at.toISOString(),
        daysLeft: daysLeft(p, now) ?? r.daysLeft,
      };
    }
  }
  return { items: (await withSlugs(repos, sorted)).map((p) => toOwnerListing(p, now)), counts, reminder };
}

export async function listNotifications(repos: Repositories, auth: AuthUser): Promise<ReminderItem[]> {
  const user = await repos.users.get(auth.uid);
  if (!user?.owner?.enabled || !user.owner.notify.expiryReminders) return [];
  const now = new Date();
  const items = (await repos.properties.listByOwner(auth.uid)).filter((p) => !p.unitId); // the app reminds about managed rooms
  return items
    .flatMap((p) =>
      listingReminders(p, now).map<ReminderItem>((r) => ({
        id: r.id,
        kind: r.kind,
        propertyId: p.id,
        propertyTitle: p.title,
        at: r.at.toISOString(),
        daysLeft: r.daysLeft,
      })),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
}

export async function getPropertyStats(repos: Repositories, auth: AuthUser, id: string): Promise<PropertyStats> {
  const { p } = await loadOwned(repos, auth, id);
  const now = new Date();
  // Views are counted per UTC day (by the app and by `recordUnique`), so they are read, and each
  // day is named, by the same UTC keys: an IST key would look a day ahead until 05:30.
  const last7Keys = lastDayKeys(7, now, utcDayKey);
  const last30Keys = lastDayKeys(30, now, utcDayKey);
  const keys = [...new Set([...last7Keys, ...last30Keys])];
  const counts = new Map((await repos.views.dailyCounts(p.id, keys)).map((d) => [d.date, d.count]));
  const [slug, building] = await Promise.all([ensureSlug(repos, p), buildingsOf(repos, [p]).then((m) => m.get(p.id) ?? null)]);
  return {
    id: p.id,
    slug,
    title: p.title,
    property: { name: building?.name ?? propertyName(p), slug: (building && (await ensureBuildingSlug(repos, building))) ?? slug },
    locality: p.location.locality,
    status: effectiveStatus(p, now),
    totalViews: p.viewCount,
    last30Views: last30Keys.reduce((n, k) => n + (counts.get(k) ?? 0), 0),
    last7: last7Keys.map((date) => ({ date, count: counts.get(date) ?? 0 })),
    daysLeft: daysLeft(p, now),
    publishedAt: p.publishedAt?.toISOString() ?? null,
    expiresAt: p.expiresAt?.toISOString() ?? null,
    rating: { average: p.ratingSummary.average, count: p.ratingSummary.count },
    factors: factorAverages(p),
  };
}

/** Sum and count of the "owner" score across a set of listings. */
function ownerScore(list: Pick<Property, "ratingSummary">[]) {
  let sum = 0;
  let count = 0;
  for (const x of list) {
    const t = x.ratingSummary.factors.owner;
    if (t?.count) {
      sum += t.sum;
      count += t.count;
    }
  }
  return { sum, count };
}

/**
 * Best-rated owners in a city, ranked by their "owner" score across every live
 * listing. Only owners with at least one real rating appear, best first.
 */
export async function topOwners(repos: Repositories, city: string, n = 6): Promise<TopOwner[]> {
  const visible = await liveInCity(repos, city, new Date());
  const byOwner = new Map<string, Property[]>();
  for (const p of visible) byOwner.set(p.ownerId, [...(byOwner.get(p.ownerId) ?? []), p]);

  const ranked = [...byOwner.entries()]
    .map(([ownerId, list]) => {
      const { sum, count } = ownerScore(list);
      const best = [...list].sort((a, b) => (b.ratingSummary.average ?? 0) - (a.ratingSummary.average ?? 0) || b.ratingSummary.count - a.ratingSummary.count)[0];
      return { ownerId, list, count, rating: count ? sum / count : 0, best };
    })
    .filter((o) => o.count > 0)
    .sort((a, b) => b.rating - a.rating || b.count - a.count)
    .slice(0, n);
  if (!ranked.length) return [];

  const [found, slugs] = await Promise.all([repos.users.getMany(ranked.map((o) => o.ownerId)), cardSlugs(repos, ranked.map((o) => o.best))]);
  const users = new Map(found.map((u) => [u.id, u]));
  return ranked.map((o) => ({
    name: firstName(users.get(o.ownerId)?.displayName || "Owner"),
    rating: Math.round(o.rating * 10) / 10,
    ratingCount: o.count,
    listings: o.list.length,
    locality: o.best.location.locality,
    propertyId: o.best.id,
    slug: o.best.slug ?? null,
    propertySlug: slugs.get(o.best.id) ?? null,
    coverUrl: o.best.photos[0]?.url ?? null,
  }));
}
