/**
 * What tenants and seekers send the owner: complaints, the notice board, visit requests, the
 * waitlist, away days and skipped meals. Ports of the app's lib/domain (complaint, board, visit,
 * waitlist, presence) and their mappers; the documents and the rules are shared with the app.
 */
import { type Doc, MEALS, byCode, int, list, str, strOrNull, strings } from "./mappers";
import { type Building, DAY_MS, type Tenancy, VISIT_SLOT_OPTIONS } from "./models";

// ───────────── Complaints (complaints/{id} + messages) ─────────────

export const COMPLAINT_CATEGORIES = ["PLUMBING", "ELECTRICITY", "CLEANING", "FOOD", "FURNITURE", "WIFI", "OTHER"] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];
export const COMPLAINT_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export const MAX_COMPLAINT_TEXT = 1000;

/** Raised by a tenant from My Stay; the owner moves it Open → In progress → Resolved and both reply. */
export interface Complaint {
  id: string;
  ownerId: string;
  buildingId: string;
  unitId: string;
  tenancyId: string;
  raisedBy: string;
  /** About the place's caretaker: only the owner sees it. */
  aboutCaretaker: boolean;
  category: ComplaintCategory;
  text: string;
  photos: string[];
  status: ComplaintStatus;
  createdAt: number;
  updatedAt: number;
  resolvedAt: number | null;
  /** The owner's side made the last change (otherwise the tenant is waiting for an answer). */
  lastByOwner: boolean;
}

export interface ComplaintMessage {
  id: string;
  by: string;
  fromOwner: boolean;
  text: string;
  at: number;
}

export function complaintFromFirestore(id: string, d: Doc): Complaint | null {
  const category = byCode(COMPLAINT_CATEGORIES, d.category);
  const status = byCode(COMPLAINT_STATUSES, d.status);
  if (!category || !status) return null;
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    unitId: str(d.unitId),
    tenancyId: str(d.tenancyId),
    raisedBy: str(d.raisedBy),
    aboutCaretaker: d.about === "CARETAKER",
    category,
    text: str(d.text),
    photos: strings(d.photos),
    status,
    createdAt: int(d.createdAt) ?? 0,
    updatedAt: int(d.updatedAt) ?? 0,
    resolvedAt: int(d.resolvedAt),
    lastByOwner: d.lastBy === "OWNER",
  };
}

export const complaintMessageFromFirestore = (id: string, d: Doc): ComplaintMessage => ({
  id,
  by: str(d.by),
  fromOwner: d.fromOwner === true,
  text: str(d.text),
  at: int(d.at) ?? 0,
});

/** Open or in progress. */
export const complaintIsOpen = (c: Pick<Complaint, "status">) => c.status !== "RESOLVED";
/** Not resolved and the tenant spoke last: the owner owes an answer. */
export const complaintWaiting = (c: Pick<Complaint, "status" | "lastByOwner">) => complaintIsOpen(c) && !c.lastByOwner;
/** Latest change first. */
export const complaintsNewestFirst = (all: Complaint[]) => [...all].sort((a, b) => b.updatedAt - a.updatedAt);
export const replyValid = (text: string) => text.trim() !== "" && text.trim().length <= MAX_COMPLAINT_TEXT;

// ───────────── Notice board (notices/{id}) ─────────────

export const MAX_BOARD_TEXT = 500;
/** How long a notice shows unless the owner picks another day. */
export const DEFAULT_BOARD_DAYS = 7;
export const MAX_BOARD_DAYS = 60;

/** Posted by the owner to a building's tenants ("Water cut tomorrow 10–2"). */
export interface BoardNotice {
  id: string;
  ownerId: string;
  buildingId: string;
  text: string;
  pinned: boolean;
  createdAt: number;
  /** Shown until this moment (the end of the day the owner picked). */
  expiresAt: number;
}

export function boardNoticeFromFirestore(id: string, d: Doc): BoardNotice | null {
  const expiresAt = int(d.expiresAt);
  if (expiresAt === null) return null;
  return { id, ownerId: str(d.ownerId), buildingId: str(d.buildingId), text: str(d.text), pinned: d.pinned === true, createdAt: int(d.createdAt) ?? 0, expiresAt };
}
export const boardNoticeToFirestore = (n: BoardNotice): Doc => ({
  ownerId: n.ownerId,
  buildingId: n.buildingId,
  text: n.text,
  pinned: n.pinned,
  createdAt: n.createdAt,
  expiresAt: n.expiresAt,
});

/** What a board shows: notices not expired yet, pinned first, then newest. */
export const liveBoard = (all: BoardNotice[], now: number) =>
  all.filter((n) => n.expiresAt > now).sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.createdAt - a.createdAt));

/** The end of `until`, from today up to 60 days ahead. Null when it isn't. */
export function boardExpiry(until: Date, now: number): number | null {
  const today = new Date(now);
  const last = new Date(today.getFullYear(), today.getMonth(), today.getDate() + MAX_BOARD_DAYS + 1).getTime();
  const expiresAt = new Date(until.getFullYear(), until.getMonth(), until.getDate() + 1).getTime() - 1;
  return expiresAt <= now || expiresAt >= last ? null : expiresAt;
}

// ───────────── Visits (visits/{propertyId}_{seekerUid}) ─────────────

export const VISIT_STATUSES = ["REQUESTED", "ACCEPTED", "RESCHEDULED", "DONE", "CANCELLED"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];
/** Days ahead a visit can be booked. */
export const VISIT_DAYS_AHEAD = 14;

/**
 * A seeker asked to see a listing on a day, in one of the owner's slots. The owner accepts,
 * suggests another time (the seeker accepts it) or declines; either can cancel.
 */
export interface Visit {
  id: string;
  propertyId: string;
  ownerId: string;
  seekerUid: string;
  seekerName: string;
  /** Optional, so the owner can call. */
  seekerPhone: string;
  propertyName: string;
  /** Midnight of the visit day. */
  date: number;
  /** "10-12": start and end hour. */
  slot: string;
  note: string;
  status: VisitStatus;
  createdAt: number;
  updatedAt: number;
  lastBySeeker: boolean;
}

export function visitFromFirestore(id: string, d: Doc): Visit | null {
  const status = byCode(VISIT_STATUSES, d.status);
  if (!status) return null;
  return {
    id,
    propertyId: str(d.propertyId),
    ownerId: str(d.ownerId),
    seekerUid: str(d.seekerUid),
    seekerName: str(d.seekerName),
    seekerPhone: str(d.seekerPhone),
    propertyName: str(d.propertyName),
    date: int(d.date) ?? 0,
    slot: str(d.slot),
    note: str(d.note),
    status,
    createdAt: int(d.createdAt) ?? 0,
    updatedAt: int(d.updatedAt) ?? 0,
    lastBySeeker: d.lastBy !== "OWNER",
  };
}

export const slotStartHour = (slot: string) => parseInt(slot.split("-")[0] ?? "", 10) || 0;
export const slotEndHour = (slot: string) => parseInt(slot.split("-").at(-1) ?? "", 10) || 0;
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 || h === 24 ? "AM" : "PM"}`;
/** "10 AM – 12 PM", the AM and PM always in capitals like every other time shown. */
export const slotLabel = (slot: string) => `${hourLabel(slotStartHour(slot))} – ${hourLabel(slotEndHour(slot))}`;

export const visitIsOpen = (v: Pick<Visit, "status">) => v.status === "REQUESTED" || v.status === "ACCEPTED" || v.status === "RESCHEDULED";
/** When the visit's slot is over. */
export function visitEndsAt(v: Pick<Visit, "date" | "slot">): number {
  const d = new Date(v.date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), slotEndHour(v.slot)).getTime();
}
/** A request the owner hasn't answered. */
export const visitNeedsAnswer = (v: Pick<Visit, "status" | "date" | "slot">, now: number) => v.status === "REQUESTED" && visitEndsAt(v) > now;
/** Latest change first. */
export const visitsNewestFirst = (all: Visit[]) => [...all].sort((a, b) => b.updatedAt - a.updatedAt);

/**
 * The listing's slots still bookable on `day`: from tomorrow, or later today if they start at
 * least 2 hours from now; up to 14 days ahead.
 */
export function bookableSlots(listingSlots: string[], day: Date, now: number): string[] {
  const today = new Date(now);
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const first = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const last = new Date(today.getFullYear(), today.getMonth(), today.getDate() + VISIT_DAYS_AHEAD);
  if (d < first || d > last) return [];
  return VISIT_SLOT_OPTIONS.filter(
    (s) => listingSlots.includes(s) && new Date(d.getFullYear(), d.getMonth(), d.getDate(), slotStartHour(s)).getTime() >= now + 2 * 60 * 60 * 1000,
  );
}

// ───────────── Waitlist (waitlist/{propertyId}_{uid}) ─────────────

/** A seeker waiting for a space in a full place; told (in join order) when one is offered again. */
export interface WaitlistEntry {
  id: string;
  propertyId: string;
  ownerId: string;
  uid: string;
  name: string;
  joinedAt: number;
  expiresAt: number;
}
export const waitlistFromFirestore = (id: string, d: Doc): WaitlistEntry => ({
  id,
  propertyId: str(d.propertyId),
  ownerId: str(d.ownerId),
  uid: str(d.uid),
  name: str(d.name),
  joinedAt: int(d.joinedAt) ?? 0,
  expiresAt: int(d.expiresAt) ?? 0,
});
/** Listing id → the people still waiting, first to join first. */
export function waitlists(all: WaitlistEntry[], now: number): Map<string, WaitlistEntry[]> {
  const out = new Map<string, WaitlistEntry[]>();
  for (const w of [...all].sort((a, b) => a.joinedAt - b.joinedAt)) {
    if (w.expiresAt > now) out.set(w.propertyId, [...(out.get(w.propertyId) ?? []), w]);
  }
  return out;
}

// ───────────── Who's away, and meals (away/{id}, mealSkips/{tenancyId}_{yyyymmdd}) ─────────────

/** A day as yyyymmdd (local time), e.g. 20261209. */
export const dayKey = (d: Date) => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
export const dayKeyOf = (millis: number) => dayKey(new Date(millis));
export const dayStart = (key: number) => new Date(Math.trunc(key / 10000), (Math.trunc(key / 100) % 100) - 1, key % 100);

/** "I'm away" (the tenant, in the app): from one day to another, both included. */
export interface AwayPeriod {
  id: string;
  tenancyId: string;
  buildingId: string;
  ownerId: string;
  tenantUid: string;
  from: number;
  to: number;
  note: string;
  createdAt: number;
}
/** The meals a tenant skips on one day. */
export interface MealSkip {
  tenancyId: string;
  buildingId: string;
  ownerId: string;
  tenantUid: string;
  day: number;
  meals: string[];
}

export function awayFromFirestore(id: string, d: Doc): AwayPeriod | null {
  const from = int(d.from);
  const to = int(d.to);
  if (from === null || to === null) return null;
  return { id, tenancyId: str(d.tenancyId), buildingId: str(d.buildingId), ownerId: str(d.ownerId), tenantUid: str(d.tenantUid), from, to, note: str(d.note), createdAt: int(d.createdAt) ?? 0 };
}
export function mealSkipFromFirestore(d: Doc): MealSkip | null {
  const day = int(d.day);
  if (day === null) return null;
  return {
    tenancyId: str(d.tenancyId),
    buildingId: str(d.buildingId),
    ownerId: str(d.ownerId),
    tenantUid: strOrNull(d.tenantUid) ?? "",
    day,
    meals: list(d.meals).filter((m): m is string => (MEALS as readonly unknown[]).includes(m)),
  };
}

/** One meal of a day at a place: who eats, and who doesn't (skipped it or is away). */
export interface MealCount {
  meal: string;
  eating: number;
  skipping: string[];
  away: string[];
}
/** A place's day: meal counts (when it serves food) and who is away. */
export interface PlaceDay {
  day: number;
  /** Tenants living there that day. */
  living: number;
  meals: MealCount[];
  away: { name: string; period: AwayPeriod }[];
}

/**
 * `day` at a place: who is away, and for each meal (when the place serves food) how many eat.
 * Tenants not on EasyStay can't say, so they count as eating. Away days and skips count only from
 * the account that is linked to the stay now.
 */
export function placeDay(b: Pick<Building, "id" | "food">, tenancies: Tenancy[], away: AwayPeriod[], skips: MealSkip[], day: number): PlaceDay {
  const start = dayStart(day).getTime();
  const end = start + DAY_MS;
  const living = tenancies.filter((t) => t.buildingId === b.id && t.joinedAt < end && (t.leftAt === null || t.leftAt >= start));
  const byId = new Map(living.map((t) => [t.id, t]));
  const mine = (x: { tenancyId: string; tenantUid: string }) => byId.get(x.tenancyId)?.linkedUid === x.tenantUid && x.tenantUid !== "";
  const awayNow = away
    .filter((a) => a.from <= day && day <= a.to && mine(a))
    .map((a) => ({ name: byId.get(a.tenancyId)!.name, period: a }))
    .sort((x, y) => x.name.localeCompare(y.name));
  const awayIds = new Set(awayNow.map((a) => a.period.tenancyId));
  const awayNames = awayNow.map((a) => a.name);
  const meals = !b.food
    ? []
    : MEALS.map((meal) => {
        const skipping = skips
          .filter((k) => k.day === day && k.meals.includes(meal) && mine(k) && !awayIds.has(k.tenancyId))
          .map((k) => byId.get(k.tenancyId)!.name)
          .sort();
        return { meal, eating: living.length - skipping.length - awayIds.size, skipping, away: awayNames };
      });
  return { day, living: living.length, meals, away: awayNow };
}
