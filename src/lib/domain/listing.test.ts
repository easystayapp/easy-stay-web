import { expect, test } from "vitest";
import { makeProperty } from "@/test/factories";
import { isFeatured, isPubliclyVisible } from "./listing";

test("blocked listing is not public", () => {
  expect(isPubliclyVisible(makeProperty({ adminBlocked: true, adminBlockReason: "Fake photos" }))).toBe(false);
});

test("live unblocked listing is public", () => expect(isPubliclyVisible(makeProperty())).toBe(true));

test("featured only while featuredUntil is in the future", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  expect(isFeatured(makeProperty({ featuredUntil: new Date("2026-12-21T00:00:00Z") }), now)).toBe(true);
  expect(isFeatured(makeProperty({ featuredUntil: new Date("2026-12-19T00:00:00Z") }), now)).toBe(false);
  expect(isFeatured(makeProperty({ featuredUntil: null }), now)).toBe(false);
});
