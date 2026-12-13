/**
 * Rating rules.
 * - Combined rating = average of Property, Owner, Environment, Value for money
 *   and Food (Food only when the place serves meals).
 * - People who contacted the owner via EasyStay, and tenants linked to a stay in
 *   the listing's building, can rate; one rating per person, editable. Ratings
 *   stay with the property across reposts.
 * - A "verified tenant" (checked by the Worker) counts double in the average.
 * - Show "New" until a property has MIN_RATINGS_TO_SHOW ratings.
 */
import { MIN_RATINGS_TO_SHOW } from "./catalog";
import { DomainError } from "./errors";
import { RATING_FACTORS, type Rating, type RatingFactor, type RatingScores, type RatingSummary } from "./types";

export const round1 = (n: number) => Math.round(n * 10) / 10;

export function ratedFactors(foodServed: boolean): RatingFactor[] {
  return RATING_FACTORS.filter((f) => f !== "food" || foodServed);
}

export function combinedScore(scores: RatingScores): number {
  const vals = RATING_FACTORS.map((f) => scores[f]).filter((v): v is number => typeof v === "number" && v > 0);
  return vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
}

export function validateScores(raw: Partial<Record<RatingFactor, unknown>>, foodServed: boolean): RatingScores {
  const out = { food: null } as RatingScores;
  for (const f of ratedFactors(foodServed)) {
    const v = Number(raw[f]);
    if (!Number.isInteger(v) || v < 1 || v > 5) {
      throw new DomainError("invalid_input", `Rate ${f === "value" ? "value for money" : f} from 1 to 5 stars.`, {
        [f]: "required",
      });
    }
    (out as Record<RatingFactor, number | null>)[f] = v;
  }
  return out;
}

export function emptySummary(): RatingSummary {
  const factors = {} as RatingSummary["factors"];
  for (const f of RATING_FACTORS) factors[f] = { sum: 0, count: 0 };
  return { count: 0, average: null, factors };
}

/** A verified tenant's rating counts double, as in the Worker's `refreshRating` and the app's `Review.weight`. */
export const VERIFIED_WEIGHT = 2;
export const ratingWeight = (r: Pick<Rating, "verified">) => (r.verified ? VERIFIED_WEIGHT : 1);

/**
 * The aggregate the Worker keeps on the listing (`properties.rating`), for backends without a
 * Worker (in-memory, emulators). Same arithmetic as its `refreshRating`: `count` is the number of
 * ratings, and each average is weighted, so a verified tenant counts double.
 */
export function summarize(ratings: Pick<Rating, "scores" | "verified">[]): RatingSummary {
  const s = emptySummary();
  let total = 0;
  let weights = 0;
  const byFactor = {} as Record<RatingFactor, { sum: number; weight: number; count: number }>;
  for (const f of RATING_FACTORS) byFactor[f] = { sum: 0, weight: 0, count: 0 };
  for (const r of ratings) {
    const rated = RATING_FACTORS.filter((f) => typeof r.scores[f] === "number" && (r.scores[f] as number) > 0);
    if (!rated.length) continue;
    const w = ratingWeight(r);
    s.count += 1;
    total += (rated.reduce((a, f) => a + (r.scores[f] as number), 0) / rated.length) * w;
    weights += w;
    for (const f of rated) {
      byFactor[f].sum += (r.scores[f] as number) * w;
      byFactor[f].weight += w;
      byFactor[f].count += 1;
    }
  }
  // Stored as { sum, count } with count = people who rated the factor; sum / count is the weighted average.
  for (const f of RATING_FACTORS) {
    const t = byFactor[f];
    if (t.count) s.factors[f] = { sum: (t.sum / t.weight) * t.count, count: t.count };
  }
  s.average = weights ? round1(total / weights) : null;
  return s;
}

export function factorAverage(s: RatingSummary, f: RatingFactor): number | null {
  const t = s.factors[f];
  return t && t.count ? round1(t.sum / t.count) : null;
}

export function isNewListing(s: Pick<RatingSummary, "count">): boolean {
  return s.count < MIN_RATINGS_TO_SHOW;
}
