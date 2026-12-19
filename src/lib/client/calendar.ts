/**
 * Calendar arithmetic for the date picker, on the date input's "YYYY-MM-DD" strings (the person's
 * own calendar day, no time zone). These strings sort like the days they name, so ranges compare
 * as text.
 */

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

/** "2026-12-20" for 20 December 2026 (`m` from 0). */
export const dayKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** The day a "YYYY-MM-DD" names, with the month from 0; null for anything else or a day that doesn't exist. */
export function parseDay(v: string): { y: number; m: number; d: number } | null {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!r) return null;
  const [y, m, d] = [Number(r[1]), Number(r[2]) - 1, Number(r[3])];
  return m >= 0 && m < 12 && d >= 1 && d <= daysIn(y, m) ? { y, m, d } : null;
}

const fromDate = (x: Date) => dayKey(x.getFullYear(), x.getMonth(), x.getDate());
const toDate = (key: string) => {
  const p = parseDay(key)!;
  return new Date(p.y, p.m, p.d);
};

/** Today on this device's calendar. */
export const today = (now = Date.now()) => fromDate(new Date(now));

export const addDays = (key: string, n: number) => {
  const x = toDate(key);
  x.setDate(x.getDate() + n);
  return fromDate(x);
};

/** The same day `n` months on, or that month's last day when it is shorter (31 Jan → 28 Feb). */
export function addMonths(key: string, n: number): string {
  const p = parseDay(key)!;
  const first = new Date(p.y, p.m + n, 1);
  return dayKey(first.getFullYear(), first.getMonth(), Math.min(p.d, daysIn(first.getFullYear(), first.getMonth())));
}

export const inRange = (key: string, min?: string, max?: string) => (!min || key >= min) && (!max || key <= max);
export const clampDay = (key: string, min?: string, max?: string) => (min && key < min ? min : max && key > max ? max : key);

export const monthOf = (key: string) => {
  const p = parseDay(key)!;
  return { y: p.y, m: p.m };
};

/** The six weeks (Sunday first, as Indian calendars print them) that show month `m` of `y`. */
export function monthGrid(y: number, m: number): { key: string; inMonth: boolean }[] {
  const start = new Date(y, m, 1 - new Date(y, m, 1).getDay());
  return Array.from({ length: 42 }, (_, i) => {
    const x = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { key: fromDate(x), inMonth: x.getMonth() === m };
  });
}

/** "Sun, 20 Dec 2026". */
export const dayLabel = (key: string) => toDate(key).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
/** "Sunday, 20 December 2026", for screen readers. */
export const dayLabelLong = (key: string) => toDate(key).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** The years the year menu offers: from min to max, or a decade either side of `shown` where open. */
export function yearsBetween(min: string | undefined, max: string | undefined, shown: number): number[] {
  const from = Math.min(min ? parseDay(min)?.y ?? shown - 10 : shown - 10, shown);
  const to = Math.max(max ? parseDay(max)?.y ?? shown + 10 : shown + 10, shown);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}
