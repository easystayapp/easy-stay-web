import { expect, test } from "vitest";
import { attentionQueue, istMonthRange } from "./overview";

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
