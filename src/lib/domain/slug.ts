/** The readable name in a listing's website link: /properties/{slug}. */
import { areaName } from "./landing";
import { normalizeText } from "./search";

/** Lower-case words joined by hyphens, at least two: a listing id never looks like this. */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
const MAX_LENGTH = 70;

const includesWords = (all: string[], part: string[]) => all.some((_, i) => part.every((w, j) => all[i + j] === w));

/**
 * "Girls Hostel, 3 Sharing" in Kukatpally, Hyderabad → "girls-hostel-3-sharing-kukatpally-hyderabad".
 * The area and city are added only when the title doesn't already say them. The server adds
 * "-2", "-3"… when another listing has the name (see services/slugs.ts).
 */
export function slugBase(p: { title: string; locality: string; city: string }): string {
  const words = normalizeText(p.title);
  for (const part of [areaName(p.locality), p.city]) {
    const w = normalizeText(part);
    if (w.length && !includesWords(words, w)) words.push(...w);
  }
  const kept: string[] = [];
  for (const w of words) {
    if (kept.length && [...kept, w].join("-").length > MAX_LENGTH) break;
    kept.push(w.slice(0, MAX_LENGTH));
  }
  if (kept.length === 0) return "easystay-listing";
  return kept.length === 1 ? `stay-${kept[0]}` : kept.join("-");
}

/**
 * The listing's page: by its link name once it has one, by id until then (that link moves to the name).
 * A property's room opens on the property's page (`propertySlug`), which `option` tells which room to show.
 */
export const listingPath = (l: { id: string; slug?: string | null; propertySlug?: string | null }) =>
  l.propertySlug ? `/properties/${l.propertySlug}?${new URLSearchParams({ option: l.id })}` : `/properties/${l.slug || l.id}`;
