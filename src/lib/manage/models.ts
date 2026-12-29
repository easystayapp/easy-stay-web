/**
 * Property management: building → unit (room or flat) → space (bed, or the whole unit) → tenancy.
 *
 * A port of the app's `lib/domain/management_models.dart`. Codes ("PG_HOSTEL", "SHARING_2",
 * "MALE"…) are kept exactly as Firestore stores them, times are milliseconds and money is whole
 * rupees, so nothing is converted between the app and the web. Months and days follow the
 * device's time zone, as in the app.
 */

import type { FoodPhotos } from "@/lib/stay/food";

export const DAY_MS = 86_400_000;
/** A listing is shown for 15 days. */
export const LISTING_DAYS = 15;

export type PropertyTypeCode = "PG_HOSTEL" | "ROOM" | "FLAT";
export const UNIT_SIZES: Record<PropertyTypeCode, readonly string[]> = {
  PG_HOSTEL: ["SHARING_1", "SHARING_2", "SHARING_3", "SHARING_4", "SHARING_5", "SHARING_6"],
  ROOM: ["SINGLE_ROOM", "RK_1"],
  FLAT: ["BHK_1", "BHK_2", "BHK_3", "BHK_4"],
};
export const PROPERTY_TYPE_CODES = Object.keys(UNIT_SIZES) as PropertyTypeCode[];

export type BuildingKind = "PG" | "FLATS";
export const KIND_UNIT_TYPES: Record<BuildingKind, readonly PropertyTypeCode[]> = { PG: ["PG_HOSTEL"], FLATS: ["FLAT", "ROOM"] };

export const GENDER_CODES = ["MALE", "FEMALE", "ANYONE"] as const;
export type GenderCode = (typeof GENDER_CODES)[number];
export const FURNISHING_CODES = ["FURNISHED", "SEMI", "UNFURNISHED"] as const;
export type FurnishingCode = (typeof FURNISHING_CODES)[number];
export const AMENITY_CODES = ["WIFI", "AC", "PARKING", "ATTACHED_BATH"] as const;
export type AmenityCode = (typeof AMENITY_CODES)[number];
export const ELECTRICITY_CODES = ["INCLUDED", "METERED", "FIXED"] as const;
export type ElectricityCode = (typeof ELECTRICITY_CODES)[number];
export const LISTING_STATUS_CODES = ["ACTIVE", "EXPIRED", "RENTED", "PAUSED"] as const;
export type ListingStatusCode = (typeof LISTING_STATUS_CODES)[number];
export const CONTACT_METHOD_CODES = ["CALL", "WHATSAPP", "BOTH"] as const;
export type ContactMethodCode = (typeof CONTACT_METHOD_CODES)[number];
export const VISIT_SLOT_OPTIONS = ["8-10", "10-12", "12-14", "14-16", "16-18", "18-20"] as const;

/** The times a listing takes visits in: its own, or any time 8 am – 8 pm when none are set (firestore.rules agrees). */
export function offeredVisitSlots(slots: readonly string[] | undefined): string[] {
  return slots && slots.length > 0 ? [...slots] : [...VISIT_SLOT_OPTIONS];
}

/** The app's visit times only ("10-12"), in the app's order, each once. */
export function visitSlotsIn(v: unknown): string[] {
  const given = new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return VISIT_SLOT_OPTIONS.filter((s) => given.has(s));
}

export interface Location {
  /** The city's canonical name, as the app and the Worker's feeds store it. */
  city: string;
  state: string;
  locality: string;
  houseNumber: string;
  landmark: string;
  pinCode: string;
  latitude: number | null;
  longitude: number | null;
}

/** The owner's numbers, stored with a listing in properties/{id}/private/contact. */
export interface OwnerContact {
  phone: string;
  whatsapp: string | null;
  method: ContactMethodCode;
}

/** Weekly menu, kept in Firestore's shape: { MON: { BREAKFAST: { items, time } } }. */
export type FoodMenuDoc = Record<string, Record<string, { items: string; time: string }>>;

/** A PG or building. Its details are the template for the To-Let listings of all its units. */
export interface Building {
  id: string;
  ownerId: string;
  name: string;
  kind: BuildingKind;
  location: Location;
  gender: GenderCode;
  photoUrls: string[];
  furnishing: FurnishingCode | null;
  food: boolean;
  amenities: AmenityCode[];
  electricity: ElectricityCode | null;
  description: string;
  /** Floor (0 = ground) and the rooms or flats on it, as the owner laid it out; lowest floor first. */
  floors: { floor: number; rooms: number }[];
  createdAt: number;
  /** "Keep showing when full": a full room stays online marked Full. */
  showWhenFull: boolean;
  foodMenu: FoodMenuDoc;
  /** Photos of what was served, by day ("20261212") and meal, for the last week (see stay/food.ts). */
  foodPhotos: FoodPhotos;
  /** uid → name of the people who manage it for the owner (members: the Worker adds them). */
  caretakers: Record<string, string>;
  /** Invited by email, not accepted yet. */
  caretakerEmails: string[];
  /** The owner's numbers, for listings a caretaker puts online. */
  ownerContact: OwnerContact | null;
  ownerName: string;
  /** Until when its caretakers may work (Worker only). */
  teamUntil: number;
  /** Electricity price in paise per unit; 0 = not set. */
  electricityRate: number;
}

export const MAX_FLOOR = 40;
export const MAX_ROOMS_PER_FLOOR = 50;

/** Keeps only sensible floors (0–40) with 1–50 rooms each, lowest first. */
export function cleanFloors(floors: { floor: number; rooms: number }[]): { floor: number; rooms: number }[] {
  const byFloor = new Map<number, number>();
  for (const f of floors) byFloor.set(f.floor, f.rooms); // a repeated floor: the last one wins, as in a Dart map
  return [...byFloor.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([floor, rooms]) => Number.isInteger(floor) && floor >= 0 && floor <= MAX_FLOOR && rooms > 0)
    .map(([floor, rooms]) => ({ floor, rooms: Math.min(MAX_ROOMS_PER_FLOOR, Math.max(1, Math.trunc(rooms))) }));
}

export interface Bed {
  tenancyId: string | null;
  /** Offered online: while it is vacant, or ahead of a tenant's move-out (`from`). */
  toLet: boolean;
  /** Offered while still occupied: the tenant's move-out date. */
  from: number | null;
}
export const bed = (b: Partial<Bed> = {}): Bed => ({ tenancyId: b.tenancyId ?? null, toLet: b.toLet ?? false, from: b.from ?? null });
export const occupied = (b: Bed) => b.tenancyId !== null;

/** The only space of a flat or private room. */
export const WHOLE_UNIT = "UNIT";

/** A room or flat. PG rooms have one bed per sharing ("A", "B"…); other units have WHOLE_UNIT. */
export interface Unit {
  id: string;
  ownerId: string;
  buildingId: string;
  /** 0 = ground floor. */
  floor: number;
  number: string;
  type: PropertyTypeCode;
  size: string;
  /** Per bed for PG rooms, otherwise for the whole unit. */
  rent: number;
  deposit: number | null;
  /** Space key → bed, keys in order. */
  beds: Record<string, Bed>;
  /** The marketplace listing of this unit; kept and reused every time it becomes To-Let. */
  listingId: string | null;
}

export const isPg = (u: Pick<Unit, "type">) => u.type === "PG_HOSTEL";
export const unitName = (u: Pick<Unit, "type" | "number">) => (u.type === "FLAT" ? `Flat ${u.number}` : `Room ${u.number}`);
const bedList = (u: Pick<Unit, "beds">) => Object.values(u.beds);
/** Spaces offered online, including occupied ones listed ahead of the tenant's move-out. */
export const toLetCount = (u: Pick<Unit, "beds">) => bedList(u).filter((b) => b.toLet).length;
export const isFull = (u: Pick<Unit, "beds">) => bedList(u).every(occupied);
export const isEmpty = (u: Pick<Unit, "beds">) => !bedList(u).some(occupied);

/** The most current tenants one property holds on EasyStay. The web refuses more; the phone app doesn't check. */
export const MAX_TENANTS_PER_BUILDING = 100;
/** The current tenants of a building: the occupied spaces of its units, among `units`. */
export const tenantsInBuilding = (units: Pick<Unit, "buildingId" | "beds">[], buildingId: string) =>
  units.reduce((n, u) => (u.buildingId === buildingId ? n + bedList(u).filter(occupied).length : n), 0);
export const TENANT_LIMIT_MESSAGE = `This property already has ${MAX_TENANTS_PER_BUILDING} tenants, the most one property can hold on EasyStay.`;

/** The most a month's rent or a deposit can be: ₹10,00,000, as on a marketplace listing. */
export const MAX_RENT = 1_000_000;

/** When the first offered space is free: null when one is free now (or none is offered). */
export function unitAvailableFrom(u: Pick<Unit, "beds">): number | null {
  const offered = bedList(u).filter((b) => b.toLet);
  if (offered.length === 0 || offered.some((b) => !occupied(b))) return null;
  const dates = offered.map((b) => b.from).filter((d): d is number => d !== null);
  return dates.length === 0 ? null : Math.min(...dates);
}

/** Space keys for a unit: SHARING_3 → A, B, C. */
export function bedKeys(type: PropertyTypeCode, size: string): string[] {
  if (type !== "PG_HOSTEL") return [WHOLE_UNIT];
  const last = size.split("_").pop() ?? "";
  const n = /^\d+$/.test(last) ? parseInt(last, 10) : 1;
  return Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
}

/** ("101", 3) → 101, 102, 103 · ("A-09", 2) → A-09, A-10 · ("Villa", 2) → Villa 1, Villa 2. */
export function sequenceNumbers(first: string, count: number): string[] {
  const start = first.trim();
  if (count <= 1) return [start];
  const m = /^(.*?)(\d{1,9})$/.exec(start);
  if (!m) return Array.from({ length: count }, (_, i) => `${start} ${i + 1}`);
  const digits = m[2];
  return Array.from({ length: count }, (_, i) => `${m[1]}${String(parseInt(digits, 10) + i).padStart(digits.length, "0")}`);
}

export const digitsOf = (s: string, max?: number) => {
  const d = s.replace(/[^0-9]/g, "");
  return max !== undefined && d.length > max ? d.slice(0, max) : d;
};
/**
 * What a 10-digit mobile field keeps of its input: a pasted or autofilled "+91 98765 43210" or
 * "09876543210" loses its country code or 0 (not its last digits); anything else is capped at ten.
 */
export const mobileDigits = (raw: string) => {
  const d = digitsOf(raw);
  if ((d.length === 12 && d.startsWith("91")) || (d.length === 11 && d.startsWith("0"))) return d.slice(d.length - 10);
  return d.slice(0, 10);
};
export const lastTenDigits = (raw: string) => {
  const d = digitsOf(raw);
  return d.length > 10 ? d.slice(d.length - 10) : d;
};
/** "9876543210" → "+91 98765 43210", the way the app stores numbers. Other input is returned unchanged. */
export function appPhone(raw: string): string {
  const d = lastTenDigits(raw);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : raw;
}

export function compareUnits(a: Unit, b: Unit): number {
  if (a.floor !== b.floor) return a.floor - b.floor;
  const x = parseInt(digitsOf(a.number, 9), 10) || 0;
  const y = parseInt(digitsOf(b.number, 9), 10) || 0;
  return x !== y ? x - y : a.number < b.number ? -1 : a.number > b.number ? 1 : 0;
}

// ───────────── Tenants & rent ─────────────

/** One Mark paid or Undo of a month's rent: who (uid), when (ms) and the amount marked paid. */
export interface RentChange {
  month: string;
  paid: boolean;
  amount: number | null;
  by: string;
  at: number;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const keyOf = (d: Date) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}`;
/** Calendar month in the owner's time zone: "202612". */
export const monthKey = (millis: number) => keyOf(new Date(millis));
export const monthStart = (key: string) => new Date(parseInt(key.slice(0, 4), 10), parseInt(key.slice(4), 10) - 1, 1);
export function nextMonth(key: string): string {
  const d = monthStart(key);
  return keyOf(new Date(d.getFullYear(), d.getMonth() + 1, 1));
}
export function previousMonth(key: string): string {
  const d = monthStart(key);
  return keyOf(new Date(d.getFullYear(), d.getMonth() - 1, 1));
}
/** The first moment of the day after `now`, on this device's calendar: when "today" on screen stops being true. */
export function nextMidnight(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}
/** "December 2026". */
export const monthLabel = (key: string) => monthStart(key).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

export const END_REASONS = ["NOTICE", "MOVED_CITY", "OTHER_PLACE", "PRICE", "FACILITIES", "ASKED_TO_LEAVE", "OTHER"] as const;
export type EndReason = (typeof END_REASONS)[number];

export interface DepositDeduction {
  amount: number;
  reason: string;
  at: number;
}
export interface DepositRecord {
  receivedAt: number | null;
  deductions: DepositDeduction[];
  returned: number | null;
  returnedAt: number | null;
}
export const EMPTY_DEPOSIT: DepositRecord = { receivedAt: null, deductions: [], returned: null, returnedAt: null };

/** The tenant leaves on `date` (midnight of that day). A tenant's notice waits for the owner's confirmation. */
export interface MoveOutNotice {
  date: number;
  givenAt: number;
  byTenant: boolean;
  confirmed: boolean;
}
export const MAX_NOTICE_DAYS_AHEAD = 90;

/** Midnight of `day`; the move-out date must be from tomorrow to 90 days ahead. Null when it isn't. */
export function moveOutDay(day: Date, now: number): number | null {
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const last = new Date(today.getFullYear(), today.getMonth(), today.getDate() + MAX_NOTICE_DAYS_AHEAD);
  return d < tomorrow || d > last ? null : d.getTime();
}

export interface ReminderPause {
  reason: string;
  until: number;
}

export interface StayPhoto {
  url: string;
  at: number;
  byTenant: boolean;
  uid: string;
}

export interface Tenancy {
  id: string;
  ownerId: string;
  buildingId: string;
  unitId: string;
  bed: string;
  name: string;
  phone: string;
  /** Agreed monthly rent (starts as the unit's rent). */
  rent: number;
  deposit: number;
  joinedAt: number;
  createdAt: number;
  leftAt: number | null;
  /** Amount received per month key. */
  payments: Record<string, number>;
  /** The tenant's EasyStay account, once they accepted an invite (Worker only). */
  linkedUid: string | null;
  /** Day of the month rent is due (1–28); null = the day they joined. */
  dueDay: number | null;
  reminderPause: ReminderPause | null;
  notice: MoveOutNotice | null;
  /** When each paid month was marked paid. */
  paidOn: Record<string, number>;
  /** Who marked each month paid (uid). */
  paidBy: Record<string, string>;
  /** Who made the last change (the owner or a caretaker); the rules require it. */
  updatedBy: string | null;
  depositRecord: DepositRecord;
  endReason: EndReason | null;
  moveInPhotos: StayPhoto[];
  moveOutPhotos: StayPhoto[];
  /** The tenant's share of the room's electricity bill per month, added to that month's rent. */
  electricity: Record<string, number>;
  /** Every Mark paid / Undo, oldest first. Only ever added to. */
  rentLog: RentChange[];
  /**
   * Why the owner couldn't accept the tenant's "I've paid" for a month ("Not received"), by month
   * key. Shown to the tenant in My Stay while that month still reads Not received.
   */
  payNotes: Record<string, PayNote>;
}

/** The owner's (or a caretaker's) comment with "Not received". */
export interface PayNote {
  text: string;
  by: string;
  at: number;
}
export const MAX_PAY_NOTE = 200;

export const isActive = (t: Pick<Tenancy, "leftAt">) => t.leftAt === null;
export const isLinked = (t: Pick<Tenancy, "linkedUid">) => t.linkedUid !== null;
export const isPaid = (t: Pick<Tenancy, "payments">, month: string) => Object.prototype.hasOwnProperty.call(t.payments, month);
/** What the tenant owes for `month`: rent plus their electricity share. */
export const dueFor = (t: Pick<Tenancy, "rent" | "electricity">, month: string) => t.rent + (t.electricity[month] ?? 0);
/** Same rule as the Worker's reminders. */
export const rentDueDay = (t: Pick<Tenancy, "dueDay" | "joinedAt">) => t.dueDay ?? Math.min(28, new Date(t.joinedAt).getDate());
/** A caretaker (not the owner) marked `month` paid: their uid. */
export const paidByOther = (t: Pick<Tenancy, "paidBy" | "ownerId">, month: string) => {
  const by = t.paidBy[month];
  return by && by !== t.ownerId ? by : null;
};

/**
 * Months for which rent is tracked, newest first. Rent from before the tenant was added to
 * EasyStay is not chased.
 */
export function tenancyMonths(t: Pick<Tenancy, "joinedAt" | "createdAt" | "leftAt">, now: number): string[] {
  const end = monthKey(t.leftAt ?? now);
  const result: string[] = [];
  for (let m = monthKey(Math.max(t.joinedAt, t.createdAt)); m <= end; m = nextMonth(m)) result.push(m);
  return result.reverse();
}

export const unpaidMonths = (t: Tenancy, now: number) => (!isActive(t) ? [] : tenancyMonths(t, now).filter((m) => !isPaid(t, m)));
/**
 * The months of the stay that were never marked paid, newest first, whether or not the tenant has
 * left. `unpaidMonths` stops chasing at move-out (as the app and the Worker's reminders do); this
 * is for telling the owner what a move-out leaves behind, and what a past tenant still owes.
 */
export const unpaidOfStay = (t: Tenancy, now: number) => tenancyMonths(t, now).filter((m) => !isPaid(t, m));
/** What those months come to. */
export const owedForStay = (t: Tenancy, now: number) => unpaidOfStay(t, now).reduce((sum, m) => sum + dueFor(t, m), 0);

/**
 * The part of `month`'s electricity share the tenant hasn't paid, when the share was added after
 * the month was marked paid: the month still reads paid (a month is paid once it has a payment),
 * so without this the share is never asked for. 0 when the month is unpaid (the share is in what
 * is due), when the payment covered it, or when the gap is bigger than the share (the rent was
 * changed after the payment: not something to collect).
 */
export function electricityNotCollected(t: Pick<Tenancy, "rent" | "electricity" | "payments">, month: string): number {
  const share = t.electricity[month] ?? 0;
  if (share <= 0 || !isPaid(t, month)) return 0;
  const gap = dueFor(t, month) - t.payments[month];
  return gap > 0 && gap <= share ? gap : 0;
}

/**
 * The day `month`'s rent falls due. In the month the tenant moved in it is never before the
 * move-in day: nobody is late for a room they hadn't taken yet. (The Worker's reminders and the
 * Android app don't make this exception yet; their "due day" is `rentDueDay` in every month.)
 */
export function rentDueDate(t: Pick<Tenancy, "dueDay" | "joinedAt">, month: string): Date {
  const start = monthStart(month);
  const due = new Date(start.getFullYear(), start.getMonth(), rentDueDay(t));
  if (monthKey(t.joinedAt) !== month) return due;
  const joined = new Date(t.joinedAt);
  const movedIn = new Date(joined.getFullYear(), joined.getMonth(), joined.getDate());
  return movedIn > due ? movedIn : due;
}

export type MonthPay = "onTime" | "late" | "paid" | "pending";
/** On time, late, paid (date unknown) or pending. */
export function payState(t: Tenancy, month: string): MonthPay {
  if (!isPaid(t, month)) return "pending";
  const at = t.paidOn[month];
  if (at === undefined) return "paid";
  const due = rentDueDate(t, month);
  const dueEnd = new Date(due.getFullYear(), due.getMonth(), due.getDate() + 1);
  return at < dueEnd.getTime() ? "onTime" : "late";
}

/** Days `t`'s rent for `month` is late on `now`; 0 or less while not due yet. */
export function daysOverdue(t: Tenancy, month: string, now: number): number {
  const due = rentDueDate(t, month);
  const today = new Date(now);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((midnight.getTime() - due.getTime()) / DAY_MS);
}

/** What the owner types in the tenant form. */
export interface TenantInput {
  name: string;
  phone: string;
  rent: number;
  deposit: number;
  joinedAt: number;
  /** 1–28; null = the day they joined. */
  dueDay: number | null;
}
export const tenantInputValid = (t: TenantInput) => t.name.trim() !== "" && lastTenDigits(t.phone).length === 10 && t.rent > 0;

/** How long an invite code works: 24 hours from when it was made. */
export const INVITE_HOURS = 24;
export const INVITE_MS = INVITE_HOURS * 60 * 60 * 1000;
export interface Invite {
  code: string;
  ownerId: string;
  tenancyId: string;
  buildingId: string;
  createdAt: number;
  expiresAt: number;
  usedBy: string | null;
}

// ───────────── The unit's marketplace listing ─────────────

/** A marketplace listing as the app stores it (properties/{id}). Contact numbers live in private/contact. */
export interface Listing {
  id: string;
  ownerId: string;
  name: string;
  type: PropertyTypeCode;
  size: string;
  rent: number;
  location: Location;
  gender: GenderCode;
  photoUrls: string[];
  deposit: number | null;
  furnishing: FurnishingCode | null;
  food: boolean;
  amenities: AmenityCode[];
  electricity: ElectricityCode | null;
  availableFrom: number | null;
  description: string;
  /** ACTIVE past its 15 days reads as EXPIRED, as in the app. */
  status: ListingStatusCode;
  publishedAt: number;
  expiresAt: number;
  totalViews: number;
  periodViews: number;
  /** People who opened the owner's contact details or asked for a visit, each once (Worker only). */
  contactCount: number;
  /** Shown first in its locality until then (Worker only; 0 = not featured). */
  featuredUntil: number;
  tint: number;
  unitId: string | null;
  availableBeds: number | null;
  visitSlots: string[];
  foodMenu: FoodMenuDoc;
  /** Never written back: EasyStay sets them. */
  adminBlocked: boolean;
  adminBlockReason: string;
}

/** "Room 101 · Bed A", or the room's name when it is let as a whole. */
export const spaceTitle = (u: Pick<Unit, "type" | "number">, bedKey: string) =>
  bedKey === WHOLE_UNIT ? unitName(u) : `${unitName(u)} · Bed ${bedKey}`;

// ───────────── Atomic edits ─────────────

/** Everything an edit may depend on, read together. */
export interface UnitSnapshot {
  unit: Unit;
  building: Building;
  listing: Listing | null;
}

/** What an edit writes, all or nothing. */
export interface UnitEdit {
  unit: Unit;
  listing: Listing | null;
  /** `listing` does not exist yet. */
  newListing: boolean;
  /** `listing` starts a fresh 15-day period. */
  renewed: boolean;
  /** Numbers to store with a renewed listing. */
  contact: OwnerContact | null;
  started: Tenancy | null;
  endedId: string | null;
  endedAt: number;
  /** A tenancy's move-out notice to write with the unit: [tenancy id, notice or null to clear]. */
  notice: [string, MoveOutNotice | null] | null;
  /** Why `endedId` left. */
  endReason: EndReason | null;
}

// ───────────── Errors ─────────────

export type ManageErrorKind =
  | "ownerToolsOff"
  | "notFound"
  | "invalid"
  | "duplicateUnit"
  | "spaceOccupied"
  | "spaceVacant"
  | "photosNeeded"
  | "listingBlocked"
  | "ownerNumbersMissing"
  | "invalidMoveOutDate"
  | "planRequired"
  | "network"
  | "pending";

/**
 * A write that got no answer in time. It is not lost: Firestore keeps it in this tab and sends it
 * when the connection is back, so entering it again would make a second record. The tab has to
 * stay open for that (nothing is kept on disk).
 */
export const PENDING_MESSAGE = "Saved on this device. It will be sent when you're back online. Keep this page open, and don't enter it again.";

const MESSAGES: Record<ManageErrorKind, string> = {
  ownerToolsOff: "You can't manage this property from this account.",
  notFound: "This no longer exists. It may have been removed on another device.",
  invalid: "Check the details and try again.",
  duplicateUnit: "That room number is already used in this property.",
  spaceOccupied: "A tenant is staying there. Record their move-out first.",
  spaceVacant: "That space is already vacant.",
  photosNeeded: "Add at least 3 photos to the property before putting a room online.",
  listingBlocked: "This listing is blocked by EasyStay and can't go online.",
  ownerNumbersMissing: "The owner's contact numbers are missing. Ask the owner to open the app once.",
  invalidMoveOutDate: "Choose a move-out date from tomorrow up to 90 days ahead.",
  planRequired: "This is part of a paid plan. See Plans to switch it on.",
  network: "Couldn't reach EasyStay. Check your connection and try again.",
  pending: PENDING_MESSAGE,
};

export class ManageError extends Error {
  constructor(
    public readonly kind: ManageErrorKind,
    message?: string,
  ) {
    super(message ?? MESSAGES[kind]);
    this.name = "ManageError";
  }
}

/** The change is kept on this device and goes out when the connection is back: a notice to show, not a failure. */
export const isPending = (e: unknown): e is ManageError => e instanceof ManageError && e.kind === "pending";
