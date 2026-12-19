/**
 * What sits around a building and its tenants: house info, UPI ID, the weekly menu, caretakers,
 * invite codes, reminders, deposits and rent reported by UPI. Ported from the app's
 * `management_models.dart` (models and their checks); the writes are in `repo.ts`.
 */
import { type Doc, MEALS, MENU_DAYS, int, list, map, str, strOrNull } from "./mappers";
import { DAY_MS, type DepositRecord, type FoodMenuDoc, type Invite, MAX_FLOOR, type Tenancy } from "./models";

// ───────────── House info (buildings/{id}/private/house) ─────────────

/** One "important number": who (warden, cook, plumber…) and their phone. */
export interface HouseContact {
  label: string;
  phone: string;
}

/**
 * One Wi-Fi network. `floor` is the floor it serves (0 = ground); null when it covers the whole
 * place. Several floors can each have their own.
 */
export interface HouseWifi {
  floor: number | null;
  name: string;
  password: string;
}

/** What tenants of a place need day to day. Read by the owner, its caretakers and current tenants. */
export interface HouseInfo {
  /** The place's Wi-Fi networks, the main one first. */
  wifis: HouseWifi[];
  /** Free text, e.g. "10:30 PM" or "Gate closes 11 PM, ring the warden after". */
  gateTime: string;
  rules: string;
  contacts: HouseContact[];
}
export const EMPTY_HOUSE: HouseInfo = { wifis: [], gateTime: "", rules: "", contacts: [] };
export const MAX_HOUSE_CONTACTS = 5;
export const MAX_HOUSE_RULES = 1000;
export const MAX_HOUSE_WIFIS = 10;
export const MAX_WIFI_TEXT = 64;

const phoneDigits = (phone: string) => phone.replace(/\D/g, "");
export const houseContactValid = (c: HouseContact) => c.label.trim() !== "" && c.label.trim().length <= 40 && phoneDigits(c.phone).length >= 10 && c.phone.length <= 20;
const wifiFloorValid = (f: number | null) => f === null || (Number.isInteger(f) && f >= 0 && f <= MAX_FLOOR);
export const houseWifiValid = (w: HouseWifi) => w.name.length <= MAX_WIFI_TEXT && w.password.length <= MAX_WIFI_TEXT && wifiFloorValid(w.floor);
export const houseInfoValid = (h: HouseInfo) =>
  h.wifis.length <= MAX_HOUSE_WIFIS && h.wifis.every(houseWifiValid) && h.gateTime.length <= 60 && h.rules.length <= MAX_HOUSE_RULES && h.contacts.length <= MAX_HOUSE_CONTACTS && h.contacts.every(houseContactValid);

/** Nothing filled in: tenants don't see the house info at all. */
export const houseIsEmpty = (h: HouseInfo) => h.wifis.length === 0 && !h.gateTime && !h.rules && h.contacts.length === 0;

/** Trimmed, with blank Wi-Fi and number rows dropped. */
export const cleanHouseInfo = (h: HouseInfo): HouseInfo => ({
  wifis: h.wifis.filter((w) => w.name.trim() !== "" || w.password.trim() !== "").map((w) => ({ floor: w.floor, name: w.name.trim(), password: w.password.trim() })),
  gateTime: h.gateTime.trim(),
  rules: h.rules.trim(),
  contacts: h.contacts.filter((c) => c.label.trim() !== "" || c.phone.trim() !== "").map((c) => ({ label: c.label.trim(), phone: c.phone.trim() })),
});

/**
 * The first network also goes in wifiName/wifiPassword, which is all the app reads (and which it
 * overwrites, dropping `wifis`, when the owner saves from the phone). `wifis` is only written when
 * those two fields can't say it all: more than one network, or one marked for a floor.
 */
export const houseInfoToFirestore = (h: HouseInfo, ownerId: string): Doc => ({
  ownerId,
  wifiName: h.wifis[0]?.name ?? "",
  wifiPassword: h.wifis[0]?.password ?? "",
  ...(h.wifis.length > 1 || h.wifis.some((w) => w.floor !== null) ? { wifis: h.wifis.map((w) => ({ floor: w.floor, name: w.name, password: w.password })) } : {}),
  gateTime: h.gateTime,
  rules: h.rules,
  contacts: h.contacts.map((c) => ({ label: c.label, phone: c.phone })),
});

function wifisFromFirestore(d: Doc): HouseWifi[] {
  const wifis = list(d.wifis)
    .flatMap((x) => {
      const w = map(x);
      const floor = int(w.floor);
      return typeof w.name === "string" || typeof w.password === "string" ? [{ floor: floor !== null && wifiFloorValid(floor) ? floor : null, name: str(w.name), password: str(w.password) }] : [];
    })
    .filter((w) => w.name !== "" || w.password !== "")
    .slice(0, MAX_HOUSE_WIFIS);
  if (wifis.length > 0) return wifis;
  // Saved by the app, or before floors: the one network in wifiName/wifiPassword.
  const name = str(d.wifiName);
  const password = str(d.wifiPassword);
  return name !== "" || password !== "" ? [{ floor: null, name, password }] : [];
}

export const houseInfoFromFirestore = (d: Doc | undefined): HouseInfo =>
  !d
    ? EMPTY_HOUSE
    : {
        wifis: wifisFromFirestore(d),
        gateTime: str(d.gateTime),
        rules: str(d.rules),
        contacts: list(d.contacts).flatMap((c) => (typeof map(c).label === "string" && typeof map(c).phone === "string" ? [{ label: str(map(c).label), phone: str(map(c).phone) }] : [])),
      };

/**
 * The networks as a tenant on `floor` should see them: their floor's first, then the ones for the
 * whole place, then the other floors lowest first. Same order as saved when the floor is unknown.
 */
export function wifisFor(wifis: HouseWifi[], floor: number | null): HouseWifi[] {
  if (floor === null || !wifis.some((w) => w.floor !== null)) return wifis;
  const rank = (w: HouseWifi) => (w.floor === floor ? 0 : w.floor === null ? 1 : 2);
  return wifis
    .map((w, i) => ({ w, i }))
    .sort((a, b) => rank(a.w) - rank(b.w) || (rank(a.w) === 2 ? a.w.floor! - b.w.floor! : 0) || a.i - b.i)
    .map((x) => x.w);
}

// ───────────── UPI ID and caretakers ─────────────

/** UPI IDs look like name@bank. */
export const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/;
export const MAX_CARETAKER_INVITES = 10;
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ───────────── Weekly menu ─────────────

export { MEALS, MENU_DAYS };
export type MealCode = (typeof MEALS)[number];
export const MAX_MENU_ITEMS = 120;
export const MAX_MENU_TIME = 20;

/** A meal with no dishes is taken off that day. */
export function setMeal(menu: FoodMenuDoc, day: string, meal: MealCode, items: string, time: string): FoodMenuDoc {
  const d = { ...menu[day] };
  if (items.trim() === "") delete d[meal];
  else d[meal] = { items: items.trim().slice(0, MAX_MENU_ITEMS), time: time.trim().slice(0, MAX_MENU_TIME) };
  return { ...menu, [day]: d };
}
export const copyDayToAll = (menu: FoodMenuDoc, from: string): FoodMenuDoc => Object.fromEntries(MENU_DAYS.map((d) => [d, { ...menu[from] }]));
export const menuIsEmpty = (menu: FoodMenuDoc) => Object.values(menu).every((d) => Object.keys(d).length === 0);
/** "MON" for the weekday of `millis`. */
export const menuDayOf = (millis: number) => MENU_DAYS[(new Date(millis).getDay() + 6) % 7];

// ───────────── Invite codes ─────────────

export const inviteIsOpen = (i: Invite, now: number) => i.usedBy === null && i.expiresAt > now;
/** The open (unused, unexpired) invite of each tenancy: the newest one. */
export function openInvites(all: Invite[], now: number): Map<string, Invite> {
  const open = new Map<string, Invite>();
  for (const i of all) {
    if (!inviteIsOpen(i, now)) continue;
    const before = open.get(i.tenancyId);
    if (!before || i.createdAt > before.createdAt) open.set(i.tenancyId, i);
  }
  return open;
}
/** A number from 0 up to (not including) `below`, from the platform's secure random source, without modulo bias. */
function secureBelow(below: number): number {
  const limit = Math.floor(0x1_0000_0000 / below) * below;
  const word = new Uint32Array(1);
  do crypto.getRandomValues(word);
  while (word[0] >= limit);
  return word[0] % below;
}
/**
 * A 6-digit code; the tenant enters it under My Stay in the app. The length is what the app's
 * entry screen and the shared rules accept (invites/{6 digits}); guessing is held back by the
 * Worker, which counts every attempt per person, and by the code working once for 24 hours.
 * `pick` is for tests.
 */
export const newInviteCode = (pick: (below: number) => number = secureBelow) => String(100000 + pick(900000));

// ───────────── Reminders ─────────────

/** Longest an owner can pause reminders. */
export const MAX_PAUSE_DAYS = 60;
/** Midnight of the promised day: from tomorrow up to 60 days after. Null when it isn't. */
export function pauseDay(until: Date, now: number): number | null {
  const day = new Date(until.getFullYear(), until.getMonth(), until.getDate());
  const today = new Date(now);
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const last = new Date(tomorrow.getTime() + MAX_PAUSE_DAYS * DAY_MS);
  return day < tomorrow || day > last ? null : day.getTime();
}

/** What "Remind all" reached. */
export interface RemindResult {
  sent: number;
  /** Tenants who aren't on EasyStay: remind them on WhatsApp. */
  notLinked: number;
  /** Already reminded today. */
  already: number;
}

// ───────────── Deposit ─────────────

export const MAX_DEDUCTION_REASON = 80;
export const deducted = (r: DepositRecord) => r.deductions.reduce((sum, d) => sum + d.amount, 0);
/** Deductions plus what is returned can't exceed the deposit. */
export const depositRecordValid = (t: Pick<Tenancy, "deposit">, r: DepositRecord) =>
  deducted(r) + (r.returned ?? 0) <= t.deposit && r.deductions.every((d) => d.amount > 0 && d.reason.trim() !== "" && d.reason.length <= MAX_DEDUCTION_REASON);
/** What is still held: the deposit less deductions and what went back. */
export const depositHeld = (t: Pick<Tenancy, "deposit" | "depositRecord">) => Math.max(0, t.deposit - deducted(t.depositRecord) - (t.depositRecord.returned ?? 0));

// ───────────── Rent reported by UPI (rentMonths/{tenancyId}_{yyyymm}) ─────────────

export type RentStatus = "SENT" | "PAID" | "NOT_RECEIVED";
/** A rent payment the tenant reported ("I've paid"), and the owner's answer. */
export interface RentMonth {
  id: string;
  tenancyId: string;
  buildingId: string;
  ownerId: string;
  tenantUid: string | null;
  month: string;
  amount: number;
  status: RentStatus;
  /** The 12-digit UPI transaction reference; empty when they sent a screenshot only. */
  utr: string;
  /** The payment screenshot the tenant attached (a link), if any. */
  proof: string | null;
  sentAt: number;
  markedAt: number | null;
}
export function rentMonthFromFirestore(id: string, d: Doc): RentMonth | null {
  const status = d.status === "SENT" || d.status === "PAID" || d.status === "NOT_RECEIVED" ? d.status : null;
  if (!status) return null;
  return {
    id,
    tenancyId: str(d.tenancyId),
    buildingId: str(d.buildingId),
    ownerId: str(d.ownerId),
    tenantUid: strOrNull(d.tenantUid),
    month: str(d.month),
    amount: int(d.amount) ?? 0,
    status,
    utr: str(d.utr),
    proof: strOrNull(d.proof),
    sentAt: int(d.sentAt) ?? 0,
    markedAt: int(d.markedAt),
  };
}
