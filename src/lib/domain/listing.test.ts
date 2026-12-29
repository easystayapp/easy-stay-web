import { expect, test } from "vitest";
import { makeProperty } from "@/test/factories";
import { applyListingAction, daysLeft, isFeatured, isPubliclyVisible, listingReminders } from "./listing";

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

test("a listing put online has no end date: it stays public, with nothing to remind about", () => {
  const now = new Date("2026-12-29T00:00:00Z");
  const later = new Date("2028-06-01T00:00:00Z");
  const past = new Date("2026-12-01T00:00:00Z");
  for (const [status, action] of [["draft", "publish"], ["expired", "repost"], ["rented", "repost"], ["paused", "resume"]] as const) {
    const p = makeProperty({ status, expiresAt: past });
    const live = { ...p, ...applyListingAction(p, action, now) };
    expect(live).toMatchObject({ status: "active", expiresAt: null });
    expect(isPubliclyVisible(live, later)).toBe(true);
    expect(daysLeft(live, later)).toBeNull();
    expect(listingReminders(live, later)).toEqual([]);
  }
});
