/**
 * Photos of the food a place served, day by day: buildings/{id}.foodPhotos
 * { "20261212": { BREAKFAST: "https://…", DINNER: "https://…" } }.
 *
 * The owner adds one per meal on the day it is served; tenants living there see them in My Stay
 * next to the menu. Only the last week is kept, so the building document stays small. The field
 * sits beside `foodMenu` (the app saves buildings with merge and updates the menu by itself, so it
 * survives edits made on the phone).
 */
import { MEALS, type Doc, map } from "@/lib/manage/mappers";
import { DAY_MS } from "@/lib/manage/models";

export type FoodPhotos = Record<string, Record<string, string>>;
/** Days of photos kept (today and the six before it). */
export const FOOD_PHOTO_DAYS = 7;
const MAX_URL = 500;

const pad = (n: number) => String(n).padStart(2, "0");
/** "20261212" for the local day of `millis`. */
export const foodDayKey = (millis: number) => {
  const d = new Date(millis);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
};
/** The local midnight of a "20261212" key. */
export const foodDayStart = (key: string) => new Date(parseInt(key.slice(0, 4), 10), parseInt(key.slice(4, 6), 10) - 1, parseInt(key.slice(6), 10)).getTime();

/** Keeps only well-formed days, the four meals and https links. */
export function foodPhotosFromFirestore(v: unknown): FoodPhotos {
  const out: FoodPhotos = {};
  for (const [day, meals] of Object.entries(map(v))) {
    if (!/^\d{8}$/.test(day)) continue;
    const kept: Record<string, string> = {};
    for (const [meal, url] of Object.entries(map(meals))) {
      if ((MEALS as readonly string[]).includes(meal) && typeof url === "string" && /^https:\/\//.test(url) && url.length <= MAX_URL) kept[meal] = url;
    }
    if (Object.keys(kept).length > 0) out[day] = kept;
  }
  return out;
}

/** The oldest day still kept on `now`. */
const firstKept = (now: number) => foodDayKey(foodDayStart(foodDayKey(now)) - (FOOD_PHOTO_DAYS - 1) * DAY_MS + DAY_MS / 2);

/** Days from the last week (never the future), newest first. */
export const recentFoodDays = (photos: FoodPhotos, now: number) =>
  Object.keys(photos)
    .filter((d) => d >= firstKept(now) && d <= foodDayKey(now))
    .sort()
    .reverse();

/**
 * `photos` with `meal` of `day` set to `url` (null removes it), and days older than a week dropped.
 * Returns the photos to keep. (Files that fall out stay in storage: the Worker has no sweep for them.)
 */
export function withFoodPhoto(photos: FoodPhotos, day: string, meal: string, url: string | null, now: number): FoodPhotos {
  const next: FoodPhotos = {};
  for (const d of recentFoodDays(photos, now)) next[d] = { ...photos[d] };
  const meals = { ...(next[day] ?? {}) };
  if (url === null) delete meals[meal];
  else meals[meal] = url;
  if (Object.keys(meals).length > 0) next[day] = meals;
  else delete next[day];
  return next;
}

export const foodPhotosToFirestore = (photos: FoodPhotos): Doc => Object.fromEntries(Object.entries(photos).map(([d, meals]) => [d, { ...meals }]));
