import { expect, test } from "vitest";
import { makeProperty } from "@/test/factories";
import { emptyFilters, inCity, matchesFilters, sharingOptionsFor, sortProperties } from "./search";

test("featured come first, chosen sort kept inside each group", () => {
  const now = new Date();
  const soon = new Date(now.getTime() + 86_400_000);
  const a = makeProperty({ id: "a", rent: 9000 });
  const b = makeProperty({ id: "b", rent: 7000, featuredUntil: soon });
  const c = makeProperty({ id: "c", rent: 5000 });
  const d = makeProperty({ id: "d", rent: 8000, featuredUntil: soon });
  expect(sortProperties([a, b, c, d], "rent_asc", null, now).map((p) => p.id)).toEqual(["b", "d", "c", "a"]);
});

test("expired featured listing never matches filters", () => {
  const p = makeProperty({ featuredUntil: new Date(Date.now() + 86_400_000), expiresAt: new Date(Date.now() - 1000) });
  expect(matchesFilters(p, emptyFilters("Hyderabad"))).toBe(false);
});

test("blocked listing never matches filters", () => {
  expect(matchesFilters(makeProperty({ adminBlocked: true }), emptyFilters("Hyderabad"))).toBe(false);
});

test("a search made only of characters no listing can match finds nothing, not everything", () => {
  const p = makeProperty({ title: "Sunrise PG" });
  const q = (text: string) => matchesFilters(p, { ...emptyFilters("Hyderabad"), q: text });
  expect(q("sunrise")).toBe(true);
  expect(q("")).toBe(true);
  // Telugu, Devanagari, an emoji, punctuation: all normalise to no words at all.
  for (const text of ["హైదరాబాద్", "पीजी", "🏠", "---", "?!"]) expect(q(text)).toBe(false);
  // A mix still matches on the part that can.
  expect(q("sunrise పీజీ")).toBe(true);
});

test("the city is matched whatever its letter case or outer spaces", () => {
  const p = makeProperty();
  for (const city of ["Hyderabad", "hyderabad", " HYDERABAD ", ""]) expect(inCity(p, city)).toBe(true);
  expect(inCity(p, "Bengaluru")).toBe(false);
  expect(matchesFilters(p, emptyFilters("hyderabad"))).toBe(true);
});

test("a listing with too few ratings to show a score passes no rating filter, and doesn't lead 'top rated'", () => {
  const rated = (id: string, count: number, average: number) => {
    const p = makeProperty({ id });
    const factors = Object.fromEntries(Object.keys(p.ratingSummary.factors).map((f) => [f, { sum: average * count, count }])) as typeof p.ratingSummary.factors;
    return { ...p, ratingSummary: { count, average, factors } };
  };
  const one = rated("one-five-star", 1, 5);
  const many = rated("three-at-4.3", 3, 4.3);
  const f = emptyFilters("Hyderabad");
  expect(matchesFilters(one, { ...f, minRating: 4 })).toBe(false);
  expect(matchesFilters(one, { ...f, ownerRated4: true })).toBe(false);
  expect(matchesFilters(one, { ...f, areaRated4: true })).toBe(false);
  expect(matchesFilters(many, { ...f, minRating: 4 })).toBe(true);
  expect(matchesFilters(many, { ...f, ownerRated4: true, areaRated4: true })).toBe(true);
  expect(matchesFilters(one, f)).toBe(true);
  expect(sortProperties([one, many], "top_rated").map((p) => p.id)).toEqual(["three-at-4.3", "one-five-star"]);
});

test("each sharing option is offered once, though rooms and hotels have the same ones", () => {
  const all = sharingOptionsFor([]);
  expect(all).toEqual([...new Set(all)]);
  expect(all).toContain("single_room");
  expect(sharingOptionsFor(["room", "hotel"])).toEqual(["single_room", "1rk"]);
});
