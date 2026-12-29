import { afterEach, describe, expect, it } from "vitest";
import { visitDayText, visitDays, visitEndsAtIST } from "./visit-days";

const TZ = process.env.TZ;
afterEach(() => {
  if (TZ === undefined) delete process.env.TZ;
  else process.env.TZ = TZ;
});

const SLOTS = ["10-12", "16-18", "18-20"];
const istMidnight = (day: string) => Date.parse(`${day}T00:00:00+05:30`);

describe("the days a visit can be booked for", () => {
  it("are India's days on a phone east of India late at night", () => {
    process.env.TZ = "Asia/Tokyo";
    // 23:00 on 16 Dec in India; already 02:30 on 17 Dec on the phone.
    const now = Date.parse("2026-12-16T17:30:00Z");
    expect(new Date(now).getDate()).toBe(17); // the phone's own "today"

    const days = visitDays(SLOTS, now);
    expect(days).toHaveLength(15);
    // "Today" is the owner's today, stored as that day's midnight in India.
    expect(days[0].key).toBe("2026-12-16");
    expect(days[0].at).toBe(istMidnight("2026-12-16"));
    expect(days[0].slots).toEqual([]); // nothing starts 2 hours from 11 PM
    expect(days[1].key).toBe("2026-12-17");
    expect(days[1].at).toBe(istMidnight("2026-12-17"));
    expect(days[1].slots).toEqual(SLOTS);
    expect(days[14].key).toBe("2026-12-30");
    // The day's name is India's too.
    expect(visitDayText(days[1].at)).toMatch(/17 Dec/);
  });

  it("are India's days on a phone west of India in the small hours there", () => {
    process.env.TZ = "America/Los_Angeles";
    // 01:00 on 17 Dec in India; still 11:30 on 16 Dec on the phone.
    const now = Date.parse("2026-12-16T19:30:00Z");
    expect(new Date(now).getDate()).toBe(16);

    const days = visitDays(SLOTS, now);
    expect(days[0].key).toBe("2026-12-17");
    expect(days[0].at).toBe(istMidnight("2026-12-17"));
    expect(days[0].slots).toEqual(SLOTS);
    expect(visitDayText(days[0].at)).toMatch(/17 Dec/);
  });

  it("offer today's slots only when they start at least 2 hours from now, in India's time", () => {
    process.env.TZ = "Asia/Tokyo";
    const now = Date.parse("2026-12-16T14:01:00+05:30");
    const [today] = visitDays(SLOTS, now);
    expect(today.slots).toEqual(["18-20"]); // 16:00 is 1 h 59 min away
    expect(visitDays(SLOTS, now - 60_000)[0].slots).toEqual(["16-18", "18-20"]);
  });

  it("keep the slots in the app's order and drop ones the listing doesn't offer", () => {
    const now = Date.parse("2026-12-16T06:00:00+05:30");
    expect(visitDays(["18-20", "9-11", "10-12"], now)[1].slots).toEqual(["10-12", "18-20"]);
  });

  it("know when a visit's slot is over, whatever the phone's zone", () => {
    process.env.TZ = "Asia/Tokyo";
    expect(visitEndsAtIST({ date: istMidnight("2026-12-17"), slot: "10-12" })).toBe(Date.parse("2026-12-17T12:00:00+05:30"));
  });
});
