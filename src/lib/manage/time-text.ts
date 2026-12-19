/**
 * Times the owner sets for a place: a meal's time (buildings.foodMenu[DAY][MEAL].time, up to 20
 * characters) and when the gate closes (house.gateTime, up to 60). The app shows these as written
 * and reads no time out of them, so they stay display text: "8:00 AM", "8:00 AM – 9:30 AM",
 * "10:30 PM · ring the warden after". These helpers turn a time picker's "HH:MM" (24-hour) into that text
 * and back, and read what people typed before there were pickers ("8–9:30 am", "8.30 pm").
 */

const pad = (n: number) => String(n).padStart(2, "0");
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** "08:00" → "8:00 AM", "22:30" → "10:30 PM". Empty for anything that isn't a picker's HH:MM. */
export function toDisplay(value: string): string {
  const m = HHMM.exec(value);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

type Half = "a" | "p";
/** A time as typed: the hour and minutes, and the half of the day when it says one. */
interface Typed {
  h: number;
  min: number;
  half: Half | null;
  /** Written with minutes ("8:30", not "8"). */
  full: boolean;
}
const TYPED = /^(\d{1,2})(?:[:.](\d{2}))?\s*(?:([ap])\.?\s?m\.?)?$/i;

function typed(text: string): Typed | null {
  const m = TYPED.exec(text.trim());
  if (!m) return null;
  const t: Typed = { h: Number(m[1]), min: Number(m[2] ?? 0), half: m[3] ? (m[3].toLowerCase() as Half) : null, full: m[2] !== undefined };
  if (t.min > 59 || (t.half ? t.h < 1 || t.h > 12 : t.h > 23)) return null;
  return t;
}
const inHalf = (t: Typed, half: Half) => `${pad((t.h % 12) + (half === "p" ? 12 : 0))}:${pad(t.min)}`;
/**
 * The time when it can only mean one thing: it names AM or PM, or it is on the 24-hour clock
 * ("20:30", "00:15"). A bare "8:30" could be morning or evening, so it is not guessed.
 */
const certain = (t: Typed) => (t.half ? inHalf(t, t.half) : t.full && (t.h === 0 || t.h > 12) ? `${pad(t.h)}:${pad(t.min)}` : null);
const other = (half: Half): Half => (half === "a" ? "p" : "a");

/** "8:00 AM" → "08:00"; also "8.30 pm", "8 PM", "10:30pm", "20:30". Null when it isn't one clear time. */
export function parseDisplay(text: string): string | null {
  const t = typed(text);
  return t ? certain(t) : null;
}

export interface TimeRange {
  from: string;
  /** Null for a single time. */
  to: string | null;
}

/**
 * "8:00 AM – 9:30 AM" → 08:00 to 09:30, and a single time → that time with no end. A half of the
 * day said once counts for both ends ("8–9:30 am"), turned around when the range would otherwise
 * run backwards ("11–1 pm" starts at 11 AM). Null for text that isn't a time or a range.
 */
export function parseRange(text: string): TimeRange | null {
  const parts = text.trim().split(/\s*(?:–|—|-|\bto\b)\s*/i);
  if (parts.length === 1) {
    const from = parseDisplay(parts[0]);
    return from ? { from, to: null } : null;
  }
  if (parts.length !== 2) return null;
  const a = typed(parts[0]);
  const b = typed(parts[1]);
  if (!a || !b) return null;
  let from = certain(a);
  let to = certain(b);
  if (!from && to && b.half && a.h >= 1 && a.h <= 12) {
    from = inHalf(a, b.half);
    if (from > to) from = inHalf(a, other(b.half));
  } else if (from && !to && a.half && b.h >= 1 && b.h <= 12) {
    to = inHalf(b, a.half);
    if (to < from) to = inHalf(b, other(a.half));
  }
  return from && to ? { from, to } : null;
}

/** ("08:00", "09:30") → "8:00 AM – 9:30 AM"; ("08:00", null) → "8:00 AM". Empty without a start. At most 19 characters. */
export function formatRange(from: string, to: string | null): string {
  const start = toDisplay(from);
  const end = to ? toDisplay(to) : "";
  return start && end ? `${start} – ${end}` : start;
}

// ───────────── Gate time ─────────────

const GATE_NOTE = " · ";
/** The longest note that still fits house.gateTime (60 characters) after the time. */
export const MAX_GATE_NOTE = 60 - "12:00 AM".length - GATE_NOTE.length;

/** "10:30 PM · ring the warden after" → 22:30 and the note (as typed). Null when it doesn't start with a time. */
export function parseGate(text: string): { time: string; note: string } | null {
  const at = text.indexOf(GATE_NOTE);
  const time = parseDisplay(at < 0 ? text : text.slice(0, at));
  return time ? { time, note: at < 0 ? "" : text.slice(at + GATE_NOTE.length) } : null;
}

/** The note is kept as typed (a space at its end included), so it can be edited a letter at a time; saving trims it. */
export const formatGate = (time: string, note: string) => (note.trim() === "" ? toDisplay(time) : `${toDisplay(time)}${GATE_NOTE}${note}`);

// ───────────── The 12-hour picker ─────────────

export type Period = "AM" | "PM";
/** What the picker shows: hour "1"–"12", minutes "00"–"59", AM or PM. An empty part is not picked yet. */
export interface ClockParts {
  hour: string;
  minute: string;
  period: Period | "";
}

export const CLOCK_HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
/** Minutes offered, every 5. A saved time off the 5s ("8:07 AM") is still shown: see `minuteOptions`. */
export const CLOCK_MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
export const NO_TIME: ClockParts = { hour: "", minute: "", period: "" };

/** "20:30" → 8, "30", PM. Nothing picked for anything that isn't a picker's HH:MM. */
export function splitTime(value: string): ClockParts {
  const m = HHMM.exec(value);
  if (!m) return NO_TIME;
  const h = Number(m[1]);
  return { hour: String(h % 12 === 0 ? 12 : h % 12), minute: m[2], period: h < 12 ? "AM" : "PM" };
}

/** 8, "30", PM → "20:30"; 12 AM is "00:…". Empty until every part is picked. */
export function joinTime({ hour, minute, period }: ClockParts): string {
  const h = Number(hour);
  if (!period || !/^\d{1,2}$/.test(hour) || h < 1 || h > 12 || !/^[0-5]\d$/.test(minute)) return "";
  return `${pad((h % 12) + (period === "PM" ? 12 : 0))}:${minute}`;
}

/** The 5-minute steps, with the picked minute among them when it isn't on one. */
export const minuteOptions = (minute: string) => (minute === "" || CLOCK_MINUTES.includes(minute) ? CLOCK_MINUTES : [...CLOCK_MINUTES, minute].sort());
