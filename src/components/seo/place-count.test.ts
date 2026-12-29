import { describe, expect, it } from "vitest";
import { CARD_CAP, placeCounts } from "./place-count";

const card = (over: Partial<{ type: string; availableFor: string; food: boolean }> = {}) => ({ type: "pg", availableFor: "anyone", food: false, ...over });
const stats = (count: number) => ({ count, pg: count, room: 0, flat: 0, female: 0, anyone: count, withFood: 0 });

describe("how many places a landing page says it has", () => {
  it("counts the cards, not the rooms behind them", () => {
    // One PG with five rooms and one flat: seven listings, two places.
    const c = placeCounts({ listings: [card({ food: true }), card({ type: "flat", availableFor: "female" })], stats: { ...stats(6), flat: 1, count: 7 } });
    expect(c).toEqual({ count: 2, more: false, text: "2", pg: 1, room: 0, flat: 1, female: 1, anyone: 1, withFood: 1 });
  });

  it("is zero with no cards", () => {
    expect(placeCounts({ listings: [], stats: stats(0) })).toMatchObject({ count: 0, more: false, text: "0" });
  });

  it("is exact when the full list fits the cap", () => {
    const listings = Array.from({ length: CARD_CAP }, () => card());
    expect(placeCounts({ listings, stats: stats(CARD_CAP) })).toMatchObject({ count: CARD_CAP, more: false, text: String(CARD_CAP) });
  });

  it("says 'at least' when the list was cut at the cap, and falls back to the listing counts for the rest", () => {
    const listings = Array.from({ length: CARD_CAP }, () => card({ food: true }));
    const s = { ...stats(60), withFood: 40 };
    const c = placeCounts({ listings, stats: s });
    expect(c).toMatchObject({ count: CARD_CAP, more: true, text: `${CARD_CAP}+` });
    expect(c.withFood).toBe(40);
    expect(c.pg).toBe(60);
  });
});
