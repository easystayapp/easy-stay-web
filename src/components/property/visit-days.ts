/**
 * The days and times a visit can be booked for, in India's time whatever the phone's zone:
 * the owner reads the visit in India, so "today" and "10 AM" must mean theirs. A visit's `date`
 * is the midnight that starts its day in India (on a phone set to India, exactly what the app
 * stores: its own local midnight).
 */
import { DAY_MS, addDays, dayKey, parseDayKey } from "@/lib/domain/time";
import { VISIT_DAYS_AHEAD, slotEndHour, slotStartHour } from "@/lib/manage/community";
import { VISIT_SLOT_OPTIONS } from "@/lib/manage/models";

const IST = "Asia/Kolkata";
const HOUR_MS = DAY_MS / 24;
/** A slot can be booked until 2 hours before it starts (as in the app). */
const LEAD_MS = 2 * HOUR_MS;

export interface VisitDay {
  /** YYYY-MM-DD in India. */
  key: string;
  /** Midnight that starts the day in India: what the visit stores as its `date`. */
  at: number;
  /** The listing's slots still bookable that day. */
  slots: string[];
}

/** Today (in India) and the next 14 days, each with the listing's slots that can still be booked. */
export function visitDays(offered: readonly string[], now: number): VisitDay[] {
  return Array.from({ length: VISIT_DAYS_AHEAD + 1 }, (_, i) => {
    const key = dayKey(addDays(new Date(now), i));
    const at = parseDayKey(key)!.getTime();
    return { key, at, slots: VISIT_SLOT_OPTIONS.filter((s) => offered.includes(s) && at + slotStartHour(s) * HOUR_MS >= now + LEAD_MS) };
  });
}

/** When the visit's slot is over, in India's time. */
export const visitEndsAtIST = (v: { date: number; slot: string }) => parseDayKey(dayKey(new Date(v.date)))!.getTime() + slotEndHour(v.slot) * HOUR_MS;

/** "Tue, 16 Dec". */
export const visitDayText = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: IST });
/** "Tue". */
export const visitWeekday = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { weekday: "short", timeZone: IST });
/** "16 Dec". */
export const visitDayMonth = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: IST });
