import { expect, test } from "vitest";
import { attentionQueue, istBuckets, istMonthRange, overviewBucket, parseOverviewRange } from "./overview";

test("istMonthRange covers the calendar month in India time", () => {
  // 31 Dec 2026 20:00 UTC is already 1 Jan 2027 01:30 in India.
  const [start, end] = istMonthRange(new Date("2026-12-31T20:00:00Z"));
  expect(new Date(start).toISOString()).toBe("2026-12-31T18:30:00.000Z");
  expect(new Date(end).toISOString()).toBe("2027-01-31T18:30:00.000Z");
});

test("attentionQueue puts deadline queues first, then waiting work, then empty ones", () => {
  const keys = attentionQueue({
    overdueCases: 0, takedownsOpen: 2, openReports: 3, ownerRequests: 0, planRequests: 1,
    pendingVerifications: null, openCases: 4,
  }).map((i) => [i.key, i.urgent]);
  expect(keys).toEqual([
    ["takedownsOpen", true],
    ["openReports", false],
    ["planRequests", false],
    ["openCases", false],
    ["overdueCases", false],
    ["ownerRequests", false],
    ["pendingVerifications", false],
  ]);
});

test("parseOverviewRange takes 7, 28 or 90; nothing means 7; anything else is refused", () => {
  expect(parseOverviewRange(null)).toBe(7);
  expect(parseOverviewRange("")).toBe(7);
  expect(parseOverviewRange("28")).toBe(28);
  expect(parseOverviewRange("90")).toBe(90);
  expect(parseOverviewRange("30")).toBeNull();
  expect(parseOverviewRange("7abc")).toBeNull();
});

test("istBuckets: daily for 7 and 28 days, 13 back-to-back weeks for 90", () => {
  const now = new Date("2026-12-11T06:30:00Z");
  expect(overviewBucket(28)).toBe("day");
  expect(istBuckets(now, 28)).toHaveLength(28);
  const weeks = istBuckets(now, 90);
  expect(overviewBucket(90)).toBe("week");
  expect(weeks).toHaveLength(13);
  expect(weeks.every((w) => w.end - w.start === 7 * 86_400_000)).toBe(true);
  expect(weeks.every((w, i) => i === 0 || w.start === weeks[i - 1].end)).toBe(true);
  // The last week ends at midnight tonight in India.
  expect(new Date(weeks[12].end).toISOString()).toBe("2026-12-11T18:30:00.000Z");
  expect(weeks[12].day).toBe("2026-12-05");
});
