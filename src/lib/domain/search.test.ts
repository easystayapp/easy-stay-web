import { expect, test } from "vitest";
import { makeProperty } from "@/test/factories";
import { emptyFilters, matchesFilters, sortProperties } from "./search";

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
