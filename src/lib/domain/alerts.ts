/**
 * New place alerts: `users/{uid}.alertPrefs`, the same map the EasyStay app writes
 * (`alertPrefsToFirestore` in its `lib/data/firebase_mappers.dart`). The Worker matches it
 * whenever a listing goes live and sends the notification, so the website only saves the map.
 *
 *   { enabled, city, localities[], nearMe: { lat, lng, km } | null, types[], maxRent, gender,
 *     sizes[], frequency }
 *
 * - `city` is the city's canonical `name`, exactly as listings store `properties.city`
 *   ("Mumbai Metropolitan Region (MMR)"), not the website's short `label`.
 * - The area is chosen one way at a time: up to 3 localities of that city (none = the whole
 *   city), or "Near me" (a position saved once, with a radius of 2, 5 or 10 km).
 * - The whole map is replaced on every save, so cleared parts really go.
 */
import { SHARING_BY_TYPE } from "./catalog";
import type { City } from "./content";
import type { Gender, PropertyType, SharingOption } from "./types";

/** Types the app's alerts know. Hotels are website-only: the app would drop that code on its next save. */
export const ALERT_TYPES = ["pg", "room", "flat"] as const satisfies readonly PropertyType[];
export type AlertType = (typeof ALERT_TYPES)[number];

export const ALERT_KM_OPTIONS = [2, 5, 10] as const;
export type AlertKm = (typeof ALERT_KM_OPTIONS)[number];
/** The radius the website starts with for "Near me". */
export const DEFAULT_ALERT_KM: AlertKm = 10;

export const MAX_ALERT_LOCALITIES = 3;
/** A budget the app accepts (its `saveAlertPrefs`). */
export const ALERT_RENT = { min: 500, max: 1_000_000 } as const;

export const ALERT_FREQUENCIES = ["instant", "daily"] as const;
export type AlertFrequency = (typeof ALERT_FREQUENCIES)[number];

/** Only for one gender, or null = for anyone. (A place open to anyone always matches.) */
export type AlertGender = Exclude<Gender, "anyone">;

/** The position saved once when "Near me" is set up (not followed live), and the radius. */
export interface NearMe {
  lat: number;
  lng: number;
  km: AlertKm;
}

export interface AlertPrefs {
  enabled: boolean;
  /** Canonical city name (`City.name`). */
  city: string;
  /** Up to MAX_ALERT_LOCALITIES localities, exactly as in the city's list. Empty with no `nearMe` = the whole city. */
  localities: string[];
  nearMe: NearMe | null;
  /** Empty = any type. */
  types: AlertType[];
  maxRent: number | null;
  gender: AlertGender | null;
  /** Empty = any size. */
  sizes: SharingOption[];
  frequency: AlertFrequency;
}

export type AlertArea = "localities" | "nearMe";

/* ------------------------------------------------------------------ codes */

/** Stored codes, the same as on listings (`properties.type`, `.size`, `.gender`). */
const TYPE_CODE: Record<AlertType, string> = { pg: "PG_HOSTEL", room: "ROOM", flat: "FLAT" };
const SIZE_CODE: Record<SharingOption, string> = {
  "1_sharing": "SHARING_1",
  "2_sharing": "SHARING_2",
  "3_sharing": "SHARING_3",
  "4_sharing": "SHARING_4",
  "5_sharing": "SHARING_5",
  "6_sharing": "SHARING_6",
  single_room: "SINGLE_ROOM",
  "1rk": "RK_1",
  "1bhk": "BHK_1",
  "2bhk": "BHK_2",
  "3bhk": "BHK_3",
  "4bhk": "BHK_4",
};
const GENDER_CODE: Record<AlertGender, string> = { male: "MALE", female: "FEMALE" };
const FREQUENCY_CODE: Record<AlertFrequency, string> = { instant: "INSTANT", daily: "DAILY" };

const byCode = <K extends string>(codes: Record<K, string>) => {
  const back = new Map(Object.entries(codes).map(([k, code]) => [code as string, k as K]));
  return (v: unknown): K | null => (typeof v === "string" ? (back.get(v) ?? null) : null);
};
const typeIn = byCode(TYPE_CODE);
const sizeIn = byCode(SIZE_CODE);
const genderIn = byCode(GENDER_CODE);
const frequencyIn = byCode(FREQUENCY_CODE);

/* ---------------------------------------------------------------- helpers */

/** Sizes offered for the chosen types (all alert types when none is chosen), in catalog order. */
export function alertSizesFor(types: readonly AlertType[]): SharingOption[] {
  return [...new Set((types.length ? ALERT_TYPES.filter((t) => types.includes(t)) : ALERT_TYPES).flatMap((t) => SHARING_BY_TYPE[t]))];
}

export function defaultAlertPrefs(city: string): AlertPrefs {
  return { enabled: false, city, localities: [], nearMe: null, types: [], maxRent: null, gender: null, sizes: [], frequency: "instant" };
}

/** Another city: its localities don't apply to the new one. A saved "Near me" position is kept. */
export function withAlertCity(p: AlertPrefs, city: string): AlertPrefs {
  return city === p.city ? p : { ...p, city, localities: [] };
}

/** Other types: sizes that no longer belong to them are dropped, as the app does. */
export function withAlertTypes(p: AlertPrefs, types: AlertType[]): AlertPrefs {
  const kept = ALERT_TYPES.filter((t) => types.includes(t));
  const allowed = alertSizesFor(kept);
  return { ...p, types: kept, sizes: p.sizes.filter((s) => allowed.includes(s)) };
}

/** What is saved for the way of choosing the area that is showing: the other way is cleared. */
export function forAlertArea(p: AlertPrefs, area: AlertArea): AlertPrefs {
  return area === "nearMe" ? { ...p, localities: [] } : { ...p, nearMe: null };
}

/** A typed budget ("12,000", "") as a number of rupees, or null for "any". */
export function parseAlertRent(text: string): number | null {
  const digits = text.replace(/\D/g, "");
  return digits ? Number(digits) : null;
}

/* ------------------------------------------------------------- validation */

export const NEAR_ME_NEEDED = "Set your location, or choose localities instead.";

/**
 * Why these alerts can't be saved, or null when they can. The app's rules (`saveAlertPrefs`):
 * alerts that are off are saved as they are; alerts that are on need a city from the list, at
 * most 3 of its localities or "Near me" (never both), a radius of 2, 5 or 10 km and a sensible budget.
 */
export function validateAlertPrefs(p: AlertPrefs, cities: Pick<City, "name" | "localities">[]): string | null {
  if (!p.enabled) return null;
  const city = cities.find((c) => c.name === p.city);
  if (!city) return "Choose a city.";
  if (p.nearMe && p.localities.length) return "Choose localities or Near me, not both.";
  if (p.localities.length > MAX_ALERT_LOCALITIES) return `Choose up to ${MAX_ALERT_LOCALITIES} localities.`;
  if (!p.localities.every((l) => city.localities.includes(l))) return "Choose localities from the list for this city.";
  if (p.nearMe) {
    const { lat, lng, km } = p.nearMe;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return NEAR_ME_NEEDED;
    if (!ALERT_KM_OPTIONS.includes(km)) return "Choose 2, 5 or 10 km.";
  }
  if (p.maxRent != null && (!Number.isInteger(p.maxRent) || p.maxRent < ALERT_RENT.min || p.maxRent > ALERT_RENT.max)) {
    return `Enter a budget from ₹${ALERT_RENT.min.toLocaleString("en-IN")} to ₹${ALERT_RENT.max.toLocaleString("en-IN")}, or leave it empty.`;
  }
  if (!p.types.every((t) => ALERT_TYPES.includes(t))) return "Choose PG, room or flat.";
  const sizes = alertSizesFor(ALERT_TYPES);
  if (!p.sizes.every((s) => sizes.includes(s))) return "Choose a sharing or BHK size from the list.";
  if (!ALERT_FREQUENCIES.includes(p.frequency)) return "Choose how often to hear from us.";
  return null;
}

/* ---------------------------------------------------------------- mapping */

/**
 * The stored map. Always every key, so `updateDoc(ref, { alertPrefs })` replaces the old map
 * whole. With "Near me" set the localities are written empty: one way of choosing the area.
 */
export function alertPrefsToFirestore(p: AlertPrefs): Record<string, unknown> {
  return {
    enabled: p.enabled,
    city: p.city,
    localities: p.nearMe ? [] : p.localities.slice(0, MAX_ALERT_LOCALITIES),
    nearMe: p.nearMe ? { lat: p.nearMe.lat, lng: p.nearMe.lng, km: p.nearMe.km } : null,
    types: p.types.map((t) => TYPE_CODE[t]),
    maxRent: p.maxRent,
    gender: p.gender ? GENDER_CODE[p.gender] : null,
    sizes: p.sizes.map((s) => SIZE_CODE[s]),
    frequency: FREQUENCY_CODE[p.frequency],
  };
}

const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const known = <T,>(values: (T | null)[]): T[] => [...new Set(values.filter((x): x is T => x !== null))];

/** Reads the stored map as the app does; null when the person never set alerts up. */
export function alertPrefsFromFirestore(v: unknown): AlertPrefs | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const m = v as Record<string, unknown>;
  const near = m.nearMe && typeof m.nearMe === "object" ? (m.nearMe as Record<string, unknown>) : null;
  const lat = finite(near?.lat);
  const lng = finite(near?.lng);
  const km = finite(near?.km);
  const nearMe: NearMe | null =
    lat === null || lng === null || km === null
      ? null
      : { lat, lng, km: ALERT_KM_OPTIONS.find((k) => k === km) ?? DEFAULT_ALERT_KM };
  const maxRent = finite(m.maxRent);
  return {
    enabled: m.enabled === true,
    city: typeof m.city === "string" ? m.city : "",
    // One way of choosing the area: a stored "Near me" wins, as in the Worker's matching.
    localities: nearMe ? [] : strings(m.localities).slice(0, MAX_ALERT_LOCALITIES),
    nearMe,
    types: known(strings(m.types).map(typeIn)),
    maxRent: maxRent === null ? null : Math.trunc(maxRent),
    gender: genderIn(m.gender),
    sizes: known(strings(m.sizes).map(sizeIn)),
    frequency: frequencyIn(m.frequency) ?? "instant",
  };
}
