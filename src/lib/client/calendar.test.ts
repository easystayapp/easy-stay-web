import { describe, expect, test } from "vitest";
import { addDays, addMonths, clampDay, dayKey, dayLabel, inRange, monthGrid, monthOf, parseDay, yearsBetween } from "./calendar";

describe("calendar days", () => {
  test("reads and writes the date input's YYYY-MM-DD", () => {
    expect(parseDay("2026-12-20")).toEqual({ y: 2026, m: 11, d: 20 });
    expect(dayKey(2026, 0, 5)).toBe("2026-01-05");
    for (const bad of ["", "2026-13-01", "2026-02-30", "20-12-2026", "2026-1-5"]) expect(parseDay(bad)).toBeNull();
  });

  test("moves by days and months across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2026-12-20", 7)).toBe("2026-12-27");
    // A month on from 31 Jan is the last day of February, not 3 March.
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });

  test("keeps a day within min and max (either may be missing)", () => {
    expect(inRange("2026-12-20", "2026-12-01", "2026-12-31")).toBe(true);
    expect(inRange("2026-11-30", "2026-12-01", undefined)).toBe(false);
    expect(inRange("2027-01-01", undefined, "2026-12-31")).toBe(false);
    expect(clampDay("2026-11-30", "2026-12-01", undefined)).toBe("2026-12-01");
    expect(clampDay("2027-01-01", undefined, "2026-12-31")).toBe("2026-12-31");
  });

  test("a month is six weeks from Sunday, the days around it marked as outside", () => {
    const grid = monthGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual({ key: "2026-11-29", inMonth: false });
    expect(grid[2]).toEqual({ key: "2026-12-01", inMonth: true });
    expect(grid.filter((c) => c.inMonth)).toHaveLength(31);
    expect(monthOf("2026-12-20")).toEqual({ y: 2026, m: 11 });
  });

  test("labels a day for people and lists years for the year menu", () => {
    expect(dayLabel("2026-12-20")).toBe("Sun, 20 Dec 2026");
    expect(yearsBetween("2024-05-01", "2026-12-31", 2026)).toEqual([2024, 2025, 2026]);
    // Without bounds: a decade either side of the shown year.
    expect(yearsBetween(undefined, undefined, 2026)).toHaveLength(21);
  });
});
