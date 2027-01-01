/**
 * Search filters: one shape used by the URL, the API and every storage
 * adapter. Adapters may push some filters down to the database, but
 * `matchesFilters` is the reference behaviour and is always applied.
 */
import { MIN_RATINGS_TO_SHOW, PROPERTY_TYPE_LABEL, SHARING_BY_TYPE, SHARING_LABEL } from "./catalog";
import { factorAverage } from "./rating";
import { isFeatured, isPubliclyVisible } from "./listing";
import { addDays, parseDayKey, startOfDayIST } from "./time";
import {
  AMENITIES,
  FURNISHINGS,
  GENDERS,
  PROPERTY_TYPES,
  SHARING_OPTIONS,
  type Amenity,
  type Furnishing,
  type Gender,
  type GeoPoint,
  type Property,
  type PropertyType,
  type SharingOption,
} from "./types";

export const SORTS = ["newest", "rent_asc", "top_rated", "distance"] as const;
export type SearchSort = (typeof SORTS)[number];
export const SORT_LABEL: Record<SearchSort, string> = {
  newest: "Newest",
  rent_asc: "Rent: low to high",
  top_rated: "Top rated",
  distance: "Nearest first",
};

export const PAGE_SIZE = 12;

export interface SearchFilters {
  city: string;
  q: string;
  types: PropertyType[];
  sharing: SharingOption[];
  minRent: number | null;
  maxRent: number | null;
  genders: Gender[];
  furnishing: Furnishing[];
  food: "yes" | "no" | null;
  amenities: Amenity[];
  /** "now", "15d", or a YYYY-MM-DD date the seeker wants to move in by. */
  availableBy: string | null;
  minRating: 3 | 4 | null;
  ownerRated4: boolean;
  areaRated4: boolean;
  /** Women-First: only listings with admin-verified female caretaker, guard and well-lit access. */
  womenFirst: boolean;
  /** Seeker's position for the "distance" sort (rounded to ~100 m before it reaches the URL). */
  userLat: number | null;
  userLng: number | null;
  sort: SearchSort;
  page: number;
}

export function emptyFilters(city: string): SearchFilters {
  return {
    city,
    q: "",
    types: [],
    sharing: [],
    minRent: null,
    maxRent: null,
    genders: [],
    furnishing: [],
    food: null,
    amenities: [],
    availableBy: null,
    minRating: null,
    ownerRated4: false,
    areaRated4: false,
    womenFirst: false,
    userLat: null,
    userLng: null,
    sort: "newest",
    page: 1,
  };
}

/* ------------------------------------------------------- URL round-trip */

const list = <T extends string>(v: string | null, allowed: readonly T[]): T[] =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is T => (allowed as readonly string[]).includes(s));

const num = (v: string | null): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};

const coord = (v: string | null, max: number): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
};

export function parseFilters(params: URLSearchParams, fallbackCity: string): SearchFilters {
  const rating = params.get("rating");
  const food = params.get("food");
  const sort = params.get("sort") as SearchSort | null;
  const avail = params.get("available");
  return {
    city: params.get("city")?.trim() || fallbackCity,
    q: (params.get("q") ?? "").trim().slice(0, 80),
    types: list(params.get("type"), PROPERTY_TYPES),
    sharing: list(params.get("sharing"), SHARING_OPTIONS),
    minRent: num(params.get("min")),
    maxRent: num(params.get("max")),
    genders: list(params.get("gender"), GENDERS),
    furnishing: list(params.get("furnishing"), FURNISHINGS),
    food: food === "yes" || food === "no" ? food : null,
    amenities: list(params.get("amenities"), AMENITIES),
    availableBy: avail === "now" || avail === "15d" || (avail && parseDayKey(avail)) ? avail : null,
    minRating: rating === "4" ? 4 : rating === "3" ? 3 : null,
    ownerRated4: params.get("owner4") === "1",
    areaRated4: params.get("area4") === "1",
    womenFirst: params.get("wf") === "1",
    userLat: coord(params.get("lat"), 90),
    userLng: coord(params.get("lng"), 180),
    sort: sort && (SORTS as readonly string[]).includes(sort) ? sort : "newest",
    page: Math.max(1, num(params.get("page")) ?? 1),
  };
}

export function serializeFilters(f: SearchFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.city) p.set("city", f.city);
  if (f.q) p.set("q", f.q);
  if (f.types.length) p.set("type", f.types.join(","));
  if (f.sharing.length) p.set("sharing", f.sharing.join(","));
  if (f.minRent != null) p.set("min", String(f.minRent));
  if (f.maxRent != null) p.set("max", String(f.maxRent));
  if (f.genders.length) p.set("gender", f.genders.join(","));
  if (f.furnishing.length) p.set("furnishing", f.furnishing.join(","));
  if (f.food) p.set("food", f.food);
  if (f.amenities.length) p.set("amenities", f.amenities.join(","));
  if (f.availableBy) p.set("available", f.availableBy);
  if (f.minRating) p.set("rating", String(f.minRating));
  if (f.ownerRated4) p.set("owner4", "1");
  if (f.areaRated4) p.set("area4", "1");
  if (f.womenFirst) p.set("wf", "1");
  if (f.sort === "distance" && f.userLat != null && f.userLng != null) {
    p.set("lat", f.userLat.toFixed(3));
    p.set("lng", f.userLng.toFixed(3));
  }
  if (f.sort !== "newest") p.set("sort", f.sort);
  if (f.page > 1) p.set("page", String(f.page));
  return p;
}

/** Number of active refinements (for the "Filters · N" button). */
export function activeFilterCount(f: SearchFilters): number {
  return (
    f.types.length +
    f.sharing.length +
    (f.minRent != null || f.maxRent != null ? 1 : 0) +
    f.genders.length +
    f.furnishing.length +
    (f.food ? 1 : 0) +
    f.amenities.length +
    (f.availableBy ? 1 : 0) +
    (f.minRating ? 1 : 0) +
    (f.ownerRated4 ? 1 : 0) +
    (f.areaRated4 ? 1 : 0) +
    (f.womenFirst ? 1 : 0)
  );
}

/** Sharing options relevant to the selected property types, each once: a room and a hotel share theirs. */
export function sharingOptionsFor(types: PropertyType[]): SharingOption[] {
  return [...new Set((types.length ? types : PROPERTY_TYPES).flatMap((t) => SHARING_BY_TYPE[t]))];
}

/* ------------------------------------------------------------ matching */

export function normalizeText(s: string): string[] {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);
}

const TYPE_WORDS: Record<PropertyType, string> = {
  pg: "pg pgs hostel hostels",
  room: "room rooms",
  flat: "flat flats apartment",
  hotel: "hotel hotels lodge",
};

function searchableWords(p: Property): string[] {
  return normalizeText(
    [
      p.title,
      p.location.locality,
      p.location.city,
      p.location.address,
      PROPERTY_TYPE_LABEL[p.type],
      TYPE_WORDS[p.type],
      SHARING_LABEL[p.sharing],
    ].join(" "),
  );
}

/**
 * Prefix tokens (2–15 chars) for databases without full-text search. An
 * adapter can index these and query on the first word of `q`.
 */
export function searchTokens(p: Property): string[] {
  const out = new Set<string>();
  for (const w of searchableWords(p)) {
    for (let i = 2; i <= Math.min(w.length, 15); i++) out.add(w.slice(0, i));
  }
  return [...out];
}

function availableByDate(v: string, now: Date): Date | null {
  if (v === "now") return startOfDayIST(addDays(now, 1));
  if (v === "15d") return addDays(now, 15);
  const d = parseDayKey(v);
  return d ? addDays(d, 1) : null;
}

/** Whether a listing is in `city` (letter case and outer spaces ignored). No city asked for: every listing is. */
export function inCity(p: Pick<Property, "location">, city: string): boolean {
  const want = city.trim().toLowerCase();
  return !want || p.location.city.trim().toLowerCase() === want;
}

export function matchesFilters(p: Property, f: SearchFilters, now = new Date()): boolean {
  if (!isPubliclyVisible(p, now)) return false;
  if (!inCity(p, f.city)) return false;
  if (f.q) {
    const tokens = normalizeText(f.q);
    // Text with no word in it once normalised (another script, only punctuation) can match no
    // listing. Without this check it had no tokens to fail on, and matched them all.
    if (!tokens.length) return false;
    const words = searchableWords(p);
    if (!tokens.every((t) => words.some((w) => w.startsWith(t)))) return false;
  }
  if (f.types.length && !f.types.includes(p.type)) return false;
  if (f.sharing.length && !f.sharing.includes(p.sharing)) return false;
  if (f.minRent != null && p.rent < f.minRent) return false;
  if (f.maxRent != null && p.rent > f.maxRent) return false;
  // "Anyone" listings suit every seeker; gendered listings must be asked for.
  if (f.genders.length && p.availableFor !== "anyone" && !f.genders.includes(p.availableFor)) return false;
  if (f.furnishing.length && (!p.furnishing || !f.furnishing.includes(p.furnishing))) return false;
  if (f.food === "yes" && !p.food) return false;
  if (f.food === "no" && p.food) return false;
  if (f.amenities.length && !f.amenities.every((a) => p.amenities.includes(a))) return false;
  if (f.availableBy && p.availableFrom) {
    const by = availableByDate(f.availableBy, now);
    if (by && p.availableFrom.getTime() >= by.getTime()) return false;
  }
  const s = p.ratingSummary;
  // A score is shown from MIN_RATINGS_TO_SHOW ratings on. With fewer the card says "New", so the
  // listing passes no filter on its score: one 5★ rating is not "4★ & above".
  if ((f.minRating || f.ownerRated4 || f.areaRated4) && s.count < MIN_RATINGS_TO_SHOW) return false;
  if (f.minRating && (s.average ?? 0) < f.minRating) return false;
  if (f.ownerRated4 && (factorAverage(s, "owner") ?? 0) < 4) return false;
  if (f.areaRated4 && (factorAverage(s, "environment") ?? 0) < 4) return false;
  return true;
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function sortProperties(
  items: Property[],
  sort: SearchSort,
  from: GeoPoint | null = null,
  now = new Date(),
): Property[] {
  const by = [...items];
  const newest = (a: Property, b: Property) =>
    (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
  if (sort === "distance" && from) {
    // Listings without a map pin go last, newest first.
    const km = (p: Property) => (p.location.geo ? distanceKm(from, p.location.geo) : Infinity);
    by.sort((a, b) => km(a) - km(b) || newest(a, b));
  } else if (sort === "rent_asc") by.sort((a, b) => a.rent - b.rent || newest(a, b));
  else if (sort === "top_rated") {
    // By the score the card shows: a listing still "New" (too few ratings) has none.
    const shown = (p: Property) => (p.ratingSummary.count >= MIN_RATINGS_TO_SHOW ? (p.ratingSummary.average ?? 0) : 0);
    by.sort((a, b) => shown(b) - shown(a) || newest(a, b));
  }
  else by.sort(newest);
  // Featured listings first, keeping the chosen order inside each group (guide §6).
  return [...by.filter((p) => isFeatured(p, now)), ...by.filter((p) => !isFeatured(p, now))];
}

/**
 * Human summary of the search: "PGs in Gachibowli" when the text is one of
 * the city's areas, otherwise "Places to stay matching “Sunrise” in Hyderabad".
 */
export function searchHeading(f: SearchFilters, areas: string[] = []): string {
  const noun =
    f.types.length === 1
      ? TYPE_PLURAL[f.types[0]]
      : "Places to stay";
  if (!f.q) return `${noun} in ${f.city}`;
  const q = f.q.trim().toLowerCase();
  const isArea = areas.some((a) => {
    const name = a.toLowerCase();
    return name === q || name.split(" (")[0] === q;
  });
  // "Gachibowli (Telecom Nagar, …)" reads as just "Gachibowli" in a heading.
  return isArea ? `${noun} in ${titleCase(f.q.split(/[(,/|-]/)[0].trim())}` : `${noun} matching “${f.q}” in ${f.city}`;
}

export const TYPE_PLURAL: Record<PropertyType, string> = { pg: "PGs", room: "Rooms", flat: "Flats", hotel: "Hotels" };

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/* ------------------------------------------------------------ featured */

const byRating = (a: Property, b: Property) =>
  (b.ratingSummary.average ?? 0) - (a.ratingSummary.average ?? 0) || b.ratingSummary.count - a.ratingSummary.count;

/**
 * Top-rated stays with a mix of property types: each round takes the best
 * remaining listing of every type (best first), so one type can't fill the
 * whole list. Only listings with enough ratings to show a score qualify;
 * newer listings fill any remaining slots.
 */
export function pickFeatured(items: Property[], n = 5): Property[] {
  const rated = items
    .filter((p) => p.ratingSummary.count >= MIN_RATINGS_TO_SHOW && p.ratingSummary.average != null)
    .sort(byRating);
  const queues = new Map<PropertyType, Property[]>();
  for (const p of rated) queues.set(p.type, [...(queues.get(p.type) ?? []), p]);

  const out: Property[] = [];
  while (out.length < n && [...queues.values()].some((q) => q.length)) {
    const heads = [...queues.values()].map((q) => q.shift()).filter((p): p is Property => !!p).sort(byRating);
    out.push(...heads.slice(0, n - out.length));
  }
  if (out.length < n) {
    const taken = new Set(out.map((p) => p.id));
    out.push(...sortProperties(items.filter((p) => !taken.has(p.id)), "newest").slice(0, n - out.length));
  }
  return out;
}
