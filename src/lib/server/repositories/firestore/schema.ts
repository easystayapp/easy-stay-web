/**
 * The Firestore document format shared with the EasyStay Android app
 * (easystayapp/easy-stay-mobile-app, `data/firebase/FirestoreMappers.kt`).
 * Both apps read and write the same documents, so this file is the contract:
 * upper-case enum names, epoch-millisecond times, flat location fields.
 *
 *   properties/{id}                 listing + totalViews, periodViews, dailyViews{yyyyMMdd UTC: n},
 *                                   rating{count, combined, byFactor{FACTOR: …}} (written by the Worker)
 *   properties/{id}/private/contact { phone, whatsapp, method, ownerId }   (signed-in users only)
 *   reviews/r_{propertyId}_{uid}    { propertyId, userId, reviewerName, relation, scores{FACTOR: n}, text, updatedAt,
 *                                     verified (written by the Worker: "Verified tenant") }
 *   units/{id}.buildingId, buildings/{id}.tenantUids   read only, to see whether someone was a tenant (may rate)
 *   users/{uid}                     { name, email, phone, photoUrl, lastSignInAt, ownerSettings{…},
 *                                     role, ownerRequest{…}, ownerRequestedAt, approvalNotice,
 *                                     saved[], contacted[], fcmTokens[] }
 *
 * Never written by the web (the shared rules refuse them from clients, and the
 * Admin SDK must hold to the same contract):
 *   users.role other than "pending" (EasyStay sets owner/admin/blocked in the console)
 *   properties: rating (Worker), unitId and availableBeds (app's Manage tab)
 *   reviews.verified (Worker)
 *
 * Web-only additions the Android app ignores:
 *   listingDrafts/{id}  unpublished listings (Android has no draft state and would show them)
 *   propertyViews/{…}   one-view-per-person-per-day dedupe
 *   properties: createdAt, updatedAt, availabilityConfirmedAt
 *   users: createdAt, updatedAt, savedAt{propertyId: ms}, ownerSettingsOff (owner tools turned off)
 *   users.ownerSettings: greeting, newRating, enabledAt
 */
import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import type { City } from "@/lib/domain/content";
import { emptySummary, round1 } from "@/lib/domain/rating";
import { formatPhone, normalizeIndianMobile } from "@/lib/domain/format";
import { parseRole } from "@/lib/domain/owner";
import { visitSlotsIn } from "@/lib/manage/models";
import type {
  Amenity,
  ContactMethod,
  ElectricityBilling,
  Furnishing,
  Gender,
  ListingStatus,
  OwnerRequest,
  OwnerSettings,
  Photo,
  Property,
  PropertyType,
  Rating,
  RatingFactor,
  RatingRelation,
  RatingScores,
  RatingSummary,
  SharingOption,
  User,
} from "@/lib/domain/types";

export const COLLECTIONS = {
  users: "users",
  properties: "properties",
  drafts: "listingDrafts",
  reviews: "reviews",
  views: "propertyViews",
  // The app's Manage tab. Read only here (who was a tenant of a listing's building).
  units: "units",
  buildings: "buildings",
} as const;

export type Doc = Record<string, unknown>;

/* ------------------------------------------------------------ enums */

function codec<W extends string>(pairs: [W, string][]) {
  const toStored = new Map(pairs);
  const toWeb = new Map(pairs.map(([w, s]) => [s, w] as const));
  return {
    out: (v: W) => toStored.get(v)!,
    in: (v: unknown): W | null => (typeof v === "string" ? (toWeb.get(v) ?? null) : null),
  };
}
const upper = <W extends string>(values: readonly W[]) => codec(values.map((v) => [v, v.toUpperCase()] as [W, string]));

export const TYPE = codec<PropertyType>([
  ["pg", "PG_HOSTEL"],
  ["room", "ROOM"],
  ["flat", "FLAT"],
  // Web-only for now: Android skips listings with a type it doesn't know.
  ["hotel", "HOTEL"],
]);
export const SIZE = codec<SharingOption>([
  ["1_sharing", "SHARING_1"],
  ["2_sharing", "SHARING_2"],
  ["3_sharing", "SHARING_3"],
  ["4_sharing", "SHARING_4"],
  ["5_sharing", "SHARING_5"],
  ["6_sharing", "SHARING_6"],
  ["single_room", "SINGLE_ROOM"],
  ["1rk", "RK_1"],
  ["1bhk", "BHK_1"],
  ["2bhk", "BHK_2"],
  ["3bhk", "BHK_3"],
  ["4bhk", "BHK_4"],
]);
export const GENDER = upper<Gender>(["male", "female", "anyone"]);
export const FURNISHING = upper<Furnishing>(["furnished", "semi", "unfurnished"]);
export const AMENITY = upper<Amenity>(["wifi", "ac", "parking", "attached_bath"]);
export const ELECTRICITY = upper<ElectricityBilling>(["included", "metered", "fixed"]);
export const STATUS = upper<ListingStatus>(["draft", "active", "paused", "rented", "expired"]);
export const CONTACT_METHOD = upper<ContactMethod>(["call", "whatsapp", "both"]);
export const RELATION = upper<RatingRelation>(["visited", "stayed", "living"]);
export const FACTOR = upper<RatingFactor>(["property", "owner", "environment", "value", "food"]);

/* ------------------------------------------------------------ cities */

/**
 * Listings store the city's canonical `name` (Android's catalog name); the web
 * works with the short `label`. Both come from the `cities` collection. A city is
 * looked up whatever its letter case or outer spaces: a listing saved before the
 * city was checked against the catalog may differ, and is read by city all the same
 * (`citySpellings` in domain/content.ts). Both maps are keyed by `cityKey`.
 */
export interface CityIndex {
  byName: Map<string, City>;
  byLabel: Map<string, City>;
}
const cityKey = (s: string) => s.trim().toLowerCase();
export const cityIndex = (cities: City[]): CityIndex => ({
  byName: new Map(cities.map((c) => [cityKey(c.name), c])),
  byLabel: new Map(cities.map((c) => [cityKey(c.label), c])),
});
export function cityIn(stored: unknown, idx: CityIndex): string {
  const s = typeof stored === "string" ? stored : "";
  return idx.byName.get(cityKey(s))?.label ?? s;
}
export function cityOut(label: string, idx: CityIndex): { city: string; state: string } {
  const c = idx.byLabel.get(cityKey(label)) ?? idx.byName.get(cityKey(label));
  return { city: c?.name ?? label, state: c?.state ?? "" };
}

/* ------------------------------------------------------------ primitives */

export const ms = (d: Date | null | undefined) => (d ? d.getTime() : null);
/** A listing's end date; null when it has none (stored as NO_EXPIRY_MS). */
export function endIn(v: unknown): Date | null {
  const end = date(v);
  return end && end.getTime() < NO_EXPIRY_MS ? end : null;
}
export function date(v: unknown): Date | null {
  if (typeof v === "number" && v > 0) return new Date(v);
  if (v && typeof v === "object" && "toDate" in v && typeof (v as { toDate: unknown }).toDate === "function") {
    return (v as { toDate: () => Date }).toDate();
  }
  return null;
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Android stores "+91 98765 43210"; the web domain uses E.164. */
export const phoneIn = (v: unknown) => (typeof v === "string" && v ? (normalizeIndianMobile(v) ?? v) : null);
export const phoneOut = (e164: string | null | undefined) => (e164 ? formatPhone(e164) : null);

/** UTC day key Android uses for `dailyViews` ("yyyyMMdd"). */
export const utcDayKey = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");

/** Same placeholder tint Android picks: Java `String.hashCode` of the id, mod 3. */
export function tintFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(31, h) + id.charCodeAt(i)) | 0;
  return (h & 0x7fffffff) % 3;
}

/* ------------------------------------------------------------ photos */

/** Storage key for a photo URL (R2 public URL, the Worker's /files/ URL, or a bundled path). */
export function photoPath(url: string): string {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/+$/, "");
  if (base && url.startsWith(`${base}/`)) return decodeURIComponent(url.slice(base.length + 1));
  const files = /^https?:\/\/[^/]+\/files\/(.+)$/.exec(url);
  if (files) return decodeURIComponent(files[1]);
  if (url.startsWith("/")) return url.slice(1);
  try {
    return decodeURIComponent(new URL(url).pathname.slice(1));
  } catch {
    return "";
  }
}
const photosIn = (v: unknown): Photo[] => strings(v).filter(Boolean).map((url) => ({ url, path: photoPath(url) }));

/* ------------------------------------------------------------ property */

/** Location text the web shows as "address": Android's house number + landmark. */
const addressIn = (d: Doc) => [str(d.houseNumber), str(d.landmark)].filter((s) => s.trim()).join(", ");

export function propertyIn(id: string, d: Doc, contact: Doc | null, cities: CityIndex): Property | null {
  const type = TYPE.in(d.type);
  if (!type) return null; // Android skips unknown types too
  const lat = num(d.latitude);
  const lng = num(d.longitude);
  const created = date(d.createdAt) ?? date(d.publishedAt) ?? new Date(0);
  const inline = (d.contact as Doc | undefined) ?? null; // drafts keep the contact inline
  const c = contact ?? inline;
  return {
    id,
    ownerId: str(d.ownerId),
    type,
    sharing: SIZE.in(d.size) ?? (type === "flat" ? "1bhk" : type === "room" ? "single_room" : "1_sharing"),
    title: str(d.name),
    // A room goes by its property's name; one given to it before ("…-room-103-…") is no longer used.
    slug: typeof d.slug === "string" && d.slug && !d.unitId ? d.slug : null,
    rent: num(d.rent) ?? 0,
    deposit: num(d.deposit),
    location: {
      city: cityIn(d.city, cities),
      locality: str(d.locality),
      address: addressIn(d),
      geo: lat != null && lng != null ? { lat, lng } : null,
    },
    photos: photosIn(d.photoUrls),
    availableFor: GENDER.in(d.gender) ?? "anyone",
    contact: {
      phone: phoneIn(c?.phone) ?? "",
      whatsapp: phoneIn(c?.whatsapp),
      method: CONTACT_METHOD.in(c?.method) ?? "both",
    },
    furnishing: FURNISHING.in(d.furnishing),
    food: d.food === true,
    amenities: strings(d.amenities)
      .map((a) => AMENITY.in(a))
      .filter((a): a is Amenity => !!a),
    electricity: ELECTRICITY.in(d.electricity),
    availableFrom: date(d.availableFrom),
    description: str(d.description),
    // A status the web doesn't know (a newer app's, or none) must never read as live.
    status: STATUS.in(d.status) ?? "paused",
    publishedAt: date(d.publishedAt),
    expiresAt: endIn(d.expiresAt),
    availabilityConfirmedAt: date(d.availabilityConfirmedAt),
    viewCount: num(d.totalViews) ?? 0,
    ratingSummary: ratingSummaryIn(d.rating),
    unitId: typeof d.unitId === "string" && d.unitId ? d.unitId : null,
    availableBeds: num(d.availableBeds),
    visitSlots: visitSlotsIn(d.visitSlots),
    adminBlocked: d.adminBlocked === true,
    adminBlockReason: typeof d.adminBlockReason === "string" && d.adminBlockReason ? d.adminBlockReason : null,
    featuredUntil: date(d.featuredUntil),
    createdAt: created,
    updatedAt: date(d.updatedAt) ?? created,
  };
}

/**
 * The `amenities` to store when the web rewrites them: its own codes, then every stored code it
 * doesn't know (a newer app's), which it can neither show nor untick and so must not drop.
 */
export function amenitiesOut(amenities: Amenity[], stored: unknown): string[] {
  const unknown = strings(stored).filter((a) => !AMENITY.in(a));
  return [...new Set([...amenities.map((a) => AMENITY.out(a)), ...unknown])];
}

/**
 * Every stored field a Property determines. The adapter writes only the
 * fields that differ from the current document, so Android-only details
 * (pin code, separate landmark, view counters) survive web edits.
 * `rating`, `unitId` and `availableBeds` are deliberately absent: they are
 * read-only for the website.
 */
export function propertyOut(p: Omit<Property, "id">, cities: CityIndex): Doc {
  const { city, state } = cityOut(p.location.city, cities);
  return {
    ownerId: p.ownerId,
    name: p.title,
    type: TYPE.out(p.type),
    size: SIZE.out(p.sharing),
    rent: p.rent,
    city,
    state,
    locality: p.location.locality,
    houseNumber: p.location.address,
    landmark: "",
    latitude: p.location.geo?.lat ?? null,
    longitude: p.location.geo?.lng ?? null,
    gender: GENDER.out(p.availableFor),
    photoUrls: p.photos.map((x) => x.url),
    deposit: p.deposit,
    furnishing: p.furnishing ? FURNISHING.out(p.furnishing) : null,
    food: p.food,
    amenities: p.amenities.map((a) => AMENITY.out(a)),
    electricity: p.electricity ? ELECTRICITY.out(p.electricity) : null,
    availableFrom: ms(p.availableFrom),
    description: p.description,
    status: STATUS.out(p.status),
    publishedAt: ms(p.publishedAt) ?? 0,
    expiresAt: ms(p.expiresAt) ?? (p.publishedAt ? NO_EXPIRY_MS : 0),
    availabilityConfirmedAt: ms(p.availabilityConfirmedAt),
    createdAt: ms(p.createdAt),
    updatedAt: ms(p.updatedAt),
    // Only when known: a listing read before slots existed, or built without them, keeps what is stored.
    ...(p.visitSlots !== undefined ? { visitSlots: p.visitSlots } : {}),
  };
}

export const contactOut = (p: Pick<Property, "ownerId" | "contact">): Doc => ({
  phone: phoneOut(p.contact.phone),
  whatsapp: phoneOut(p.contact.whatsapp),
  method: CONTACT_METHOD.out(p.contact.method),
  ownerId: p.ownerId,
});

/* ------------------------------------------------------------ rating aggregate */

const numIn = (m: Doc, ...keys: string[]) => {
  for (const k of keys) {
    const v = num(m[k]);
    if (v != null) return v;
  }
  return null;
};

/**
 * The listing's `rating` map, kept up to date by the Worker after each
 * "rating" event. Reading it replaces loading every review: one listing read
 * gives its stars. `combined` is the average combined score. A `byFactor`
 * entry may be the factor's average or `{ sum | average, count }`; both are
 * accepted until the Worker's format is documented.
 */
export function ratingSummaryIn(v: unknown): RatingSummary {
  const s = emptySummary();
  if (!v || typeof v !== "object") return s;
  const m = v as Doc;
  const count = Math.round(numIn(m, "count") ?? 0);
  if (count <= 0) return s;
  s.count = count;
  for (const [key, raw] of Object.entries((m.byFactor as Doc | undefined) ?? {})) {
    const f = FACTOR.in(key.toUpperCase());
    if (!f) continue;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      s.factors[f] = { sum: raw * count, count };
    } else if (raw && typeof raw === "object") {
      const r = raw as Doc;
      const n = numIn(r, "count") ?? count;
      const avg = numIn(r, "average", "avg", "mean");
      const sum = numIn(r, "sum") ?? (avg != null ? avg * n : null);
      if (sum != null && n > 0) s.factors[f] = { sum, count: n };
    }
  }
  const combined = numIn(m, "combined", "average");
  if (combined != null) s.average = round1(combined);
  else {
    // No combined score: average of the factor averages.
    const avgs = Object.values(s.factors).filter((t) => t.count).map((t) => t.sum / t.count);
    s.average = avgs.length ? round1(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null;
  }
  return s;
}

/** Only for the emulators, where the seed and the server stand in for the Worker. */
export function ratingSummaryOut(s: RatingSummary): Doc {
  const byFactor: Record<string, number> = {};
  for (const [f, t] of Object.entries(s.factors)) if (t.count) byFactor[FACTOR.out(f as RatingFactor)] = round1(t.sum / t.count);
  return { count: s.count, combined: s.average ?? 0, byFactor };
}

/* ------------------------------------------------------------ review */

export const reviewId = (propertyId: string, userId: string) => `r_${propertyId}_${userId}`;

export function ratingIn(id: string, d: Doc): Rating | null {
  const raw = (d.scores as Record<string, unknown> | undefined) ?? {};
  const scores: Partial<Record<RatingFactor, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const f = FACTOR.in(k);
    if (f && typeof v === "number") scores[f] = v;
  }
  const rated = Object.values(scores);
  if (!rated.length) return null;
  const updated = date(d.updatedAt) ?? new Date(0);
  return {
    id,
    propertyId: str(d.propertyId),
    userId: str(d.userId),
    authorName: str(d.reviewerName),
    relation: RELATION.in(d.relation) ?? "visited",
    scores: {
      property: scores.property ?? 0,
      owner: scores.owner ?? 0,
      environment: scores.environment ?? 0,
      value: scores.value ?? 0,
      food: scores.food ?? null,
    } as RatingScores,
    combined: num(d.combined) ?? rated.reduce((a, b) => a + b, 0) / rated.length,
    review: str(d.text),
    // Set by the Worker only (read here, never written: see `ratingOut`).
    verified: d.verified === true,
    createdAt: date(d.createdAt) ?? updated,
    updatedAt: updated,
  };
}

/** No `verified`: the Worker sets it after each "rating" event, and the shared rules refuse it from anyone else. */
export function ratingOut(r: Omit<Rating, "id" | "verified">): Doc {
  const scores: Record<string, number> = {};
  for (const [k, v] of Object.entries(r.scores)) if (typeof v === "number") scores[FACTOR.out(k as RatingFactor)] = v;
  return {
    propertyId: r.propertyId,
    userId: r.userId,
    reviewerName: r.authorName,
    relation: RELATION.out(r.relation),
    scores,
    text: r.review,
    updatedAt: ms(r.updatedAt),
    createdAt: ms(r.createdAt),
    combined: r.combined,
  };
}

/* ------------------------------------------------------------ user */

function ownerIn(m: Doc | undefined, enabled: boolean): OwnerSettings | null {
  if (!m || typeof m !== "object") return null;
  return {
    enabled,
    enabledAt: date(m.enabledAt),
    contactPhone: phoneIn(m.contactNumber) ?? "",
    whatsappPhone: phoneIn(m.whatsappNumber),
    contactMethod: CONTACT_METHOD.in(m.contactMethod) ?? "both",
    greeting: typeof m.greeting === "string" && m.greeting ? m.greeting : null,
    notify: {
      expiryReminders: m.expiryReminders !== false,
      newRating: m.newRating !== false,
      weeklySummary: m.weeklySummary === true,
    },
    visitSlots: visitSlotsIn(m.visitSlots),
  };
}

export function ownerOut(o: OwnerSettings): Doc {
  return {
    contactNumber: phoneOut(o.contactPhone) ?? "",
    whatsappNumber: phoneOut(o.whatsappPhone),
    contactMethod: CONTACT_METHOD.out(o.contactMethod),
    expiryReminders: o.notify.expiryReminders,
    weeklySummary: o.notify.weeklySummary,
    newRating: o.notify.newRating,
    greeting: o.greeting,
    enabledAt: ms(o.enabledAt),
    visitSlots: o.visitSlots,
  };
}

function ownerRequestIn(v: unknown): OwnerRequest | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Doc;
  const lat = num(m.latitude);
  const lng = num(m.longitude);
  return {
    name: str(m.name),
    phone: phoneIn(m.phone) ?? "",
    address: str(m.address),
    geo: lat != null && lng != null ? { lat, lng } : null,
  };
}

export const ownerRequestOut = (r: OwnerRequest, mapLink: string | null): Doc => ({
  name: r.name,
  phone: phoneOut(r.phone),
  address: r.address,
  latitude: r.geo?.lat ?? null,
  longitude: r.geo?.lng ?? null,
  mapLink,
});

/** Owner settings the app expects that the web has no setting for (written once, with the request). */
export const APP_OWNER_DEFAULTS = { enquiryAlerts: true, rentReminders: true } as const;

const isMap = (v: unknown): v is Doc => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * The whole owner-settings map to store for `o`, given the user document as it is now. Android
 * treats any `ownerSettings` as "owner tools on", so turned-off settings are parked in
 * `ownerSettingsOff`; either way the map is kept whole. Whatever is stored (live settings first,
 * then parked ones) stays, the app's own fields included, with the web's values on top: turning
 * tools off and on again loses nothing. `appDefaults` adds the app's defaults when no live
 * settings are stored, never over a stored choice.
 */
export function ownerSettingsStored(user: Doc | undefined, o: OwnerSettings, appDefaults = false): Doc {
  const live = isMap(user?.ownerSettings) ? user.ownerSettings : null;
  const parked = isMap(user?.ownerSettingsOff) ? user.ownerSettingsOff : null;
  return { ...(appDefaults && !live ? APP_OWNER_DEFAULTS : {}), ...parked, ...live, ...ownerOut(o) };
}

export function userIn(id: string, d: Doc): User {
  const created = date(d.createdAt) ?? date(d.lastSignInAt) ?? new Date(0);
  return {
    id,
    displayName: str(d.name),
    email: typeof d.email === "string" ? d.email : null,
    phone: phoneIn(d.phone),
    photoUrl: typeof d.photoUrl === "string" ? d.photoUrl : null,
    role: parseRole(d.role),
    ownerRequest: ownerRequestIn(d.ownerRequest),
    ownerRequestedAt: date(d.ownerRequestedAt),
    // Android: ownerSettings present = owner tools on.
    owner: ownerIn(d.ownerSettings as Doc, true) ?? ownerIn(d.ownerSettingsOff as Doc, false),
    createdAt: created,
    updatedAt: date(d.updatedAt) ?? created,
  };
}

export const savedIds = (d: Doc | undefined) => strings(d?.saved);
export const contactedIds = (d: Doc | undefined) => strings(d?.contacted);
