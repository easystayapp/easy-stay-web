/**
 * The premium tools: expenses and profit, the electricity bill split, staff, inventory, tenant
 * documents, analytics, export reports and the rent agreement. Ports of the app's lib/domain
 * (management_models, expense/electricity/staff/inventory/tenant_doc use cases, analytics,
 * period_report, agreement) and their mappers. The rules refuse writes while the owner has neither
 * the free trial nor a plan; records stay and the owner can always delete them.
 */
import { type Doc, byCode, int, list, map, str, strOrNull } from "./mappers";
import {
  type Building,
  DAY_MS,
  type Listing,
  type Tenancy,
  dueFor,
  isActive,
  monthKey,
  monthStart,
  payState,
  rentDueDay,
  tenancyMonths,
  unpaidMonths,
} from "./models";
import type { Visit } from "./community";
import { type Dashboard, monthRent } from "./views";

/** The `count` month keys ending with `month`, oldest first. */
export function monthsUpTo(month: string, count: number): string[] {
  const end = monthStart(month);
  return Array.from({ length: count }, (_, i) => monthKey(new Date(end.getFullYear(), end.getMonth() - (count - 1 - i), 1).getTime()));
}
/** The 12 month keys of a year. */
export const monthsOfYear = (year: number) => Array.from({ length: 12 }, (_, i) => `${year}${String(i + 1).padStart(2, "0")}`);
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

// ───────────── Expenses and profit ─────────────

export const EXPENSE_CATEGORIES = ["MAINTENANCE", "SALARIES", "ELECTRICITY", "WATER", "INTERNET", "REPAIRS", "OTHER"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const MAX_EXPENSE_AMOUNT = 10_000_000;
export const MAX_EXPENSE_NOTE = 200;

/** expenses/{id}: a cost of one property (and optionally one room). */
export interface Expense {
  id: string;
  ownerId: string;
  buildingId: string;
  /** One room or flat; null = the whole property. */
  unitId: string | null;
  category: ExpenseCategory;
  /** Whole rupees. */
  amount: number;
  /** The day it was paid. */
  date: number;
  note: string;
  createdBy: string;
  createdAt: number;
  updatedBy: string | null;
}

export const expenseToFirestore = (e: Expense): Doc => ({
  ownerId: e.ownerId,
  buildingId: e.buildingId,
  unitId: e.unitId,
  category: e.category,
  amount: e.amount,
  date: e.date,
  note: e.note,
  createdBy: e.createdBy,
  createdAt: e.createdAt,
  ...(e.updatedBy ? { updatedBy: e.updatedBy } : {}),
});
export function expenseFromFirestore(id: string, d: Doc): Expense | null {
  const category = byCode(EXPENSE_CATEGORIES, d.category);
  const amount = int(d.amount);
  const date = int(d.date);
  if (!category || amount === null || date === null) return null;
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    unitId: strOrNull(d.unitId),
    category,
    amount,
    date,
    note: str(d.note),
    createdBy: str(d.createdBy),
    createdAt: int(d.createdAt) ?? 0,
    updatedBy: strOrNull(d.updatedBy),
  };
}

export interface ExpenseInput {
  unitId: string | null;
  category: ExpenseCategory;
  amount: number;
  date: Date;
  note: string;
}
/** A positive amount, a short note, and a day that isn't in the future. */
export function expenseInputValid(x: ExpenseInput, now: number): boolean {
  return (
    Number.isInteger(x.amount) && x.amount > 0 && x.amount <= MAX_EXPENSE_AMOUNT && x.note.trim().length <= MAX_EXPENSE_NOTE && midnight(x.date) <= midnight(new Date(now)) && x.date.getFullYear() >= 2000
  );
}

/** Rent collected − expenses for some months, for all properties or one. */
export interface ProfitSummary {
  months: string[];
  /** Rent received for those months. */
  income: number;
  /** Newest first. */
  expenses: Expense[];
  byCategory: Partial<Record<ExpenseCategory, number>>;
  spent: number;
  profit: number;
}
export function profitSummary(tenancies: Tenancy[], expenses: Expense[], months: string[], buildingId?: string | null): ProfitSummary {
  const keys = new Set(months);
  let income = 0;
  for (const t of tenancies) {
    if (buildingId && t.buildingId !== buildingId) continue;
    for (const [m, amount] of Object.entries(t.payments)) if (keys.has(m)) income += amount;
  }
  const mine = expenses
    .filter((e) => (!buildingId || e.buildingId === buildingId) && keys.has(monthKey(e.date)))
    .sort((a, b) => (b.date !== a.date ? b.date - a.date : b.createdAt - a.createdAt));
  const byCategory: Partial<Record<ExpenseCategory, number>> = {};
  for (const e of mine) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
  const spent = mine.reduce((sum, e) => sum + e.amount, 0);
  return { months, income, expenses: mine, byCategory, spent, profit: income - spent };
}

// ───────────── Electricity bill split ─────────────

export const MAX_METER_READING = 9_999_999;
/** A saved reading can be corrected for this long after it was first saved; then it is locked. */
export const METER_EDIT_MS = 24 * 60 * 60 * 1000;

/**
 * meterReadings/{unitId}_{yyyymm}: a room's meter at the end of a month. Units used = this reading
 * − the previous one; cost = units × rate; split equally between the room's tenants that month,
 * and each share is added to their rent due (tenancies.electricity).
 */
export interface MeterReading {
  id: string;
  ownerId: string;
  buildingId: string;
  unitId: string;
  month: string;
  /** The meter at the end of the month before, and at the end of this one. */
  previous: number;
  reading: number;
  /** Paise per unit. */
  rate: number;
  /** tenancyId → rupees. */
  shares: Record<string, number>;
  by: string;
  at: number;
  /** A photo of the meter (optional), as proof of the reading. */
  photo: string | null;
  /** When it was first saved. */
  createdAt: number;
}
export const meterId = (unitId: string, month: string) => `${unitId}_${month}`;
export const meterUnits = (r: Pick<MeterReading, "reading" | "previous">) => r.reading - r.previous;
/** Whole rupees. */
export const meterCostOf = (units: number, ratePaise: number) => Math.round((units * ratePaise) / 100);
export const meterCost = (r: Pick<MeterReading, "reading" | "previous" | "rate">) => meterCostOf(meterUnits(r), r.rate);
export const meterLocked = (r: Pick<MeterReading, "createdAt">, now: number) => now >= r.createdAt + METER_EDIT_MS;

/** `cost` split equally between `tenancyIds` (the first ones get the leftover rupees). */
export function splitCost(cost: number, tenancyIds: string[]): Record<string, number> {
  if (tenancyIds.length === 0) return {};
  const each = Math.floor(cost / tenancyIds.length);
  let left = cost - each * tenancyIds.length;
  return Object.fromEntries(tenancyIds.map((id) => [id, each + (left-- > 0 ? 1 : 0)]));
}

/** Tenants living in `unitId` during `month` (the electricity of that month is theirs). */
export function tenantsDuring(tenancies: Tenancy[], unitId: string, month: string): Tenancy[] {
  const start = monthStart(month);
  const from = start.getTime();
  const to = new Date(start.getFullYear(), start.getMonth() + 1, 1).getTime();
  return tenancies.filter((t) => t.unitId === unitId && t.joinedAt < to && (t.leftAt === null || t.leftAt >= from)).sort((a, b) => a.joinedAt - b.joinedAt);
}

/** "₹8.50" for 850 paise. */
export const rateLabel = (paise: number) => `₹${(paise / 100).toFixed(paise % 100 === 0 ? 0 : 2)}`;
/** "8.5" → 850 paise; null when it isn't a price between 0 and ₹100. */
export function parseRate(rupees: string): number | null {
  const v = Number(rupees.trim().replace(",", "."));
  return rupees.trim() === "" || !Number.isFinite(v) || v <= 0 || v > 100 ? null : Math.round(v * 100);
}

export const meterReadingToFirestore = (r: MeterReading): Doc => ({
  ownerId: r.ownerId,
  buildingId: r.buildingId,
  unitId: r.unitId,
  month: r.month,
  previous: r.previous,
  reading: r.reading,
  rate: r.rate,
  shares: r.shares,
  updatedBy: r.by,
  at: r.at,
  photo: r.photo,
  createdAt: r.createdAt,
});
export function meterReadingFromFirestore(d: Doc): MeterReading | null {
  const reading = int(d.reading);
  const previous = int(d.previous);
  if (reading === null || previous === null) return null;
  const at = int(d.at) ?? 0;
  const shares = Object.fromEntries(Object.entries(map(d.shares)).flatMap(([k, v]) => (int(v) === null ? [] : [[k, int(v)!]])));
  return {
    id: meterId(str(d.unitId), str(d.month)),
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    unitId: str(d.unitId),
    month: str(d.month),
    previous,
    reading,
    rate: int(d.rate) ?? 0,
    shares,
    by: str(d.updatedBy),
    at,
    photo: strOrNull(d.photo),
    createdAt: int(d.createdAt) ?? at,
  };
}

export type MeterProblem = "rateMissing" | "invalid" | "locked";
/**
 * Why a reading can't be saved, or null. The meter carries on from last month's reading (`before`);
 * a saved reading (`existing`) is corrected only for 24 hours and never once next month's (`after`)
 * starts from it. The rules check the same.
 */
export function meterProblem(
  x: { rate: number; month: string; previous: number; reading: number; existing: MeterReading | null; before: MeterReading | null; after: MeterReading | null },
  now: number,
): MeterProblem | null {
  if (x.rate <= 0) return "rateMissing";
  const whole = Number.isInteger(x.previous) && Number.isInteger(x.reading);
  if (!whole || x.previous < 0 || x.reading < x.previous || x.reading > MAX_METER_READING || x.month > monthKey(now)) return "invalid";
  if (x.before && x.previous !== x.before.reading) return "invalid";
  if (x.existing && (meterLocked(x.existing, now) || x.after)) return "locked";
  return null;
}

// ───────────── Staff ─────────────

export const STAFF_ROLES = ["COOK", "CLEANER", "SECURITY", "MANAGER", "OTHER"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
export const MAX_SALARY = 1_000_000;

/** An advance on salary; recovered from later salary payments. */
export interface StaffAdvance {
  amount: number;
  at: number;
  note: string;
}
/** The salary paid for one month: `amount` in cash after recovering `recovered` of the advances. */
export interface SalaryPayment {
  amount: number;
  recovered: number;
  at: number;
}
/** staff/{id}: a cook, cleaner, security guard… of one property, with a monthly salary. */
export interface Staff {
  id: string;
  ownerId: string;
  buildingId: string;
  name: string;
  role: StaffRole;
  phone: string;
  /** Rupees per month. */
  salary: number;
  joinedAt: number;
  leftAt: number | null;
  advances: StaffAdvance[];
  /** Month key → payment. */
  paid: Record<string, SalaryPayment>;
  createdBy: string;
  createdAt: number;
}

/** Advances not yet recovered from salary. */
export const advanceDue = (s: Pick<Staff, "advances" | "paid">) =>
  s.advances.reduce((sum, a) => sum + a.amount, 0) - Object.values(s.paid).reduce((sum, p) => sum + p.recovered, 0);
/** Months worked, newest first (up to `count`). */
export function staffMonths(s: Pick<Staff, "joinedAt" | "leftAt">, now: number, count = 12): string[] {
  const from = monthKey(s.joinedAt);
  return monthsUpTo(monthKey(s.leftAt ?? now), count)
    .reverse()
    .filter((m) => m >= from);
}
/** Paying `month`: the salary less what is still owed of advances (recovered now). */
export function salaryPayment(s: Pick<Staff, "salary" | "advances" | "paid">, at: number): SalaryPayment {
  const recovered = Math.min(advanceDue(s), s.salary);
  return { amount: s.salary - recovered, recovered, at };
}
export const salaryExpenseId = (staffId: string, month: string) => `staff_${staffId}_${month}`;

export interface StaffInput {
  name: string;
  role: StaffRole;
  phone: string;
  salary: number;
  joinedAt: Date;
}
/** A staff phone is optional; given, it is a 10-digit mobile number (digits only, as the app saves it). */
export const staffPhoneValid = (phone: string) => phone.trim() === "" || /^\d{10}$/.test(phone.trim());
export const staffInputValid = (x: StaffInput) =>
  x.name.trim() !== "" && x.name.trim().length <= 60 && staffPhoneValid(x.phone) && Number.isInteger(x.salary) && x.salary > 0 && x.salary <= MAX_SALARY;

export const staffToFirestore = (s: Staff, by: string): Doc => ({
  ownerId: s.ownerId,
  buildingId: s.buildingId,
  name: s.name,
  role: s.role,
  phone: s.phone,
  salary: s.salary,
  joinedAt: s.joinedAt,
  leftAt: s.leftAt,
  advances: s.advances.map((a) => ({ amount: a.amount, at: a.at, note: a.note })),
  paid: Object.fromEntries(Object.entries(s.paid).map(([m, p]) => [m, { amount: p.amount, recovered: p.recovered, at: p.at }])),
  createdBy: s.createdBy,
  createdAt: s.createdAt,
  updatedBy: by,
});
export function staffFromFirestore(id: string, d: Doc): Staff | null {
  const role = byCode(STAFF_ROLES, d.role);
  const salary = int(d.salary);
  if (!role || salary === null) return null;
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    name: str(d.name),
    role,
    phone: str(d.phone),
    salary,
    joinedAt: int(d.joinedAt) ?? 0,
    leftAt: int(d.leftAt),
    advances: list(d.advances).flatMap((a) => (int(map(a).amount) === null ? [] : [{ amount: int(map(a).amount)!, at: int(map(a).at) ?? 0, note: str(map(a).note) }])),
    paid: Object.fromEntries(
      Object.entries(map(d.paid)).flatMap(([m, p]) => (int(map(p).amount) === null ? [] : [[m, { amount: int(map(p).amount)!, recovered: int(map(p).recovered) ?? 0, at: int(map(p).at) ?? 0 }]])),
    ),
    createdBy: str(d.createdBy),
    createdAt: int(d.createdAt) ?? 0,
  };
}

// ───────────── Inventory and maintenance ─────────────

export const ITEM_KINDS = ["BED", "MATTRESS", "AC", "GEYSER", "WATER_PURIFIER", "FAN", "FRIDGE", "WASHING_MACHINE", "TV", "WIFI_ROUTER", "OTHER"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
/** Service intervals offered (days); 0 = no service. */
export const SERVICE_INTERVALS = [0, 90, 182, 365] as const;

/**
 * inventory/{id}: things in a room (or the whole property) and when they need a service. The
 * Worker reminds the owner and caretakers when the next service comes.
 */
export interface InventoryItem {
  id: string;
  ownerId: string;
  buildingId: string;
  unitId: string | null;
  kind: ItemKind;
  /** Brand, size or a note ("Voltas 1.5 ton"). */
  name: string;
  count: number;
  /** 0 = no service reminders. */
  serviceEveryDays: number;
  lastServiceAt: number | null;
  createdBy: string;
  createdAt: number;
}
/** When the next service is due (from the last service, or from when it was added). */
export const nextServiceAt = (i: Pick<InventoryItem, "serviceEveryDays" | "lastServiceAt" | "createdAt">) =>
  i.serviceEveryDays <= 0 ? null : (i.lastServiceAt ?? i.createdAt) + i.serviceEveryDays * DAY_MS;
export const serviceDueWithin = (i: InventoryItem, now: number, days: number) => {
  const next = nextServiceAt(i);
  return next !== null && next <= now + days * DAY_MS;
};

export interface ItemInput {
  unitId: string | null;
  kind: ItemKind;
  name: string;
  count: number;
  serviceEveryDays: number;
  lastServiceAt: Date | null;
}
export const itemInputValid = (x: ItemInput, now: number) =>
  x.name.trim().length <= 60 &&
  Number.isInteger(x.count) &&
  x.count >= 1 &&
  x.count <= 500 &&
  (SERVICE_INTERVALS as readonly number[]).includes(x.serviceEveryDays) &&
  (x.lastServiceAt === null || midnight(x.lastServiceAt) <= now);

/** nextServiceAt is stored for the Worker's query; its remindedFor is kept (written with merge). */
export const inventoryToFirestore = (i: InventoryItem, by: string): Doc => ({
  ownerId: i.ownerId,
  buildingId: i.buildingId,
  unitId: i.unitId,
  kind: i.kind,
  name: i.name,
  count: i.count,
  serviceEveryDays: i.serviceEveryDays,
  lastServiceAt: i.lastServiceAt,
  nextServiceAt: nextServiceAt(i),
  createdBy: i.createdBy,
  createdAt: i.createdAt,
  updatedBy: by,
});
export function inventoryFromFirestore(id: string, d: Doc): InventoryItem | null {
  const kind = byCode(ITEM_KINDS, d.kind);
  if (!kind) return null;
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    unitId: strOrNull(d.unitId),
    kind,
    name: str(d.name),
    count: int(d.count) ?? 1,
    serviceEveryDays: int(d.serviceEveryDays) ?? 0,
    lastServiceAt: int(d.lastServiceAt),
    createdBy: str(d.createdBy),
    createdAt: int(d.createdAt) ?? 0,
  };
}

// ───────────── Tenant documents ─────────────

export const DOC_TYPES = ["ID_PROOF", "AGREEMENT", "PHOTO", "OTHER"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const ID_KINDS = ["AADHAAR", "PAN", "DRIVING_LICENCE", "PASSPORT", "VOTER_ID", "OTHER"] as const;
export type IdKind = (typeof ID_KINDS)[number];

/**
 * tenantDocs/{id}: a tenant's ID proof, agreement or photo, kept with their consent. For Aadhaar
 * only the last 4 digits are kept, never a picture. `fileKey` (docs/<uploader>/<random>.jpg) is
 * served only by the Worker, to the owner or a working caretaker.
 */
export interface TenantDoc {
  id: string;
  ownerId: string;
  buildingId: string;
  tenancyId: string;
  type: DocType;
  idKind: IdKind | null;
  idLast4: string | null;
  fileKey: string | null;
  note: string;
  addedBy: string;
  createdAt: number;
}

export interface TenantDocInput {
  type: DocType;
  idKind: IdKind | null;
  idLast4: string;
  /** Whether a picture is attached. */
  hasFile: boolean;
  note: string;
  /** The tenant agreed to the owner keeping it. */
  consent: boolean;
}
/** Consent, an ID kind for ID proofs; Aadhaar: the last 4 digits and no picture; everything else: a picture. */
export function tenantDocInputValid(x: TenantDocInput): boolean {
  const kind = x.type === "ID_PROOF" ? x.idKind : null;
  const last4 = x.idLast4.trim();
  const aadhaar = kind === "AADHAAR";
  return x.consent && !(x.type === "ID_PROOF" && !kind) && x.note.trim().length <= 100 && (last4 === "" || /^\d{4}$/.test(last4)) && (aadhaar ? !x.hasFile && last4 !== "" : x.hasFile);
}

export const tenantDocToFirestore = (d: TenantDoc): Doc => ({
  ownerId: d.ownerId,
  buildingId: d.buildingId,
  tenancyId: d.tenancyId,
  type: d.type,
  idKind: d.idKind,
  idLast4: d.idLast4,
  fileKey: d.fileKey,
  note: d.note,
  consent: true,
  addedBy: d.addedBy,
  createdAt: d.createdAt,
});
export function tenantDocFromFirestore(id: string, d: Doc): TenantDoc | null {
  const type = byCode(DOC_TYPES, d.type);
  if (!type) return null;
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    tenancyId: str(d.tenancyId),
    type,
    idKind: byCode(ID_KINDS, d.idKind),
    idLast4: strOrNull(d.idLast4),
    fileKey: strOrNull(d.fileKey),
    note: str(d.note),
    addedBy: str(d.addedBy),
    createdAt: int(d.createdAt) ?? 0,
  };
}

// ───────────── Analytics ─────────────

/** One month of one scope (all properties or one). */
export interface MonthStats {
  month: string;
  /** Rent of everyone whose rent was tracked that month. */
  expected: number;
  /** Rent received for that month. */
  collected: number;
  expenses: number;
  profit: number;
  /** Beds / flats with a tenant at the end of the month (today for this month). */
  occupied: number;
  /** Beds / flats there are now (rooms added later count for earlier months too). */
  spaces: number;
  /** 0–1; null when there are no spaces. */
  occupancy: number | null;
}
/** A figure now and before; `rate` +0.12 = up 12%, null when there was nothing before. */
export interface Change {
  current: number;
  previous: number;
  rate: number | null;
}
const change = (current: number, previous: number): Change => ({ current, previous, rate: previous === 0 ? null : (current - previous) / Math.abs(previous) });

export interface Analytics {
  /** Oldest first, ending with this month. */
  months: MonthStats[];
  occupiedNow: number;
  spacesNow: number;
  occupancyNow: number | null;
  onTime: number;
  late: number;
  onTimeRate: number | null;
  /** Rent received against rent due over the months. */
  collectionRate: number | null;
  collectedVsLastMonth: Change;
  profitVsLastMonth: Change;
  /** January to this month, against the same months last year. */
  collectedYearToDate: Change;
  profitYearToDate: Change;
  /** Each property over the same months, most profitable first (only for all properties). */
  perProperty: { building: Building; summary: ProfitSummary }[];
}

/** `count` months ending with this month, for all properties or `buildingId`. */
export function analytics(d: Dashboard, expenses: Expense[], now: number, buildingId?: string | null, count = 12): Analytics {
  const here = (b: string) => !buildingId || b === buildingId;
  const tenancies = d.tenancies.filter((t) => here(t.buildingId));
  const spaces = d.units.filter((u) => here(u.building.id)).reduce((n, u) => n + u.spaces.length, 0);
  const keys = monthsUpTo(monthKey(now), count);
  const occupiedAt = (at: number) => new Set(tenancies.filter((t) => t.joinedAt <= at && (t.leftAt === null || t.leftAt > at)).map((t) => `${t.unitId}/${t.bed}`)).size;

  const months = keys.map((m): MonthStats => {
    const start = monthStart(m);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1).getTime() - 1;
    const profit = profitSummary(tenancies, expenses, [m], buildingId);
    const occupied = Math.min(spaces, occupiedAt(Math.min(end, now)));
    return {
      month: m,
      expected: monthRent(tenancies, m, now).expected,
      collected: profit.income,
      expenses: profit.spent,
      profit: profit.profit,
      occupied,
      spaces,
      occupancy: spaces === 0 ? null : Math.min(1, occupied / spaces),
    };
  });

  // On time: months marked paid by the end of the due day, among paid months with a known date.
  let onTime = 0;
  let late = 0;
  for (const t of tenancies) {
    for (const m of tenancyMonths(t, now)) {
      if (!keys.includes(m)) continue;
      const state = payState(t, m);
      if (state === "onTime") onTime++;
      else if (state === "late") late++;
    }
  }

  const today = new Date(now);
  const ytd = monthsOfYear(today.getFullYear()).slice(0, today.getMonth() + 1);
  const lastYtd = monthsOfYear(today.getFullYear() - 1).slice(0, today.getMonth() + 1);
  const thisYear = profitSummary(tenancies, expenses, ytd, buildingId);
  const lastYear = profitSummary(tenancies, expenses, lastYtd, buildingId);
  const cur = months[months.length - 1];
  const prev = months.length > 1 ? months[months.length - 2] : null;
  const occupiedNow = Math.min(spaces, occupiedAt(now));
  const due = months.reduce((sum, m) => sum + m.expected, 0);
  return {
    months,
    occupiedNow,
    spacesNow: spaces,
    occupancyNow: spaces === 0 ? null : occupiedNow / spaces,
    onTime,
    late,
    onTimeRate: onTime + late === 0 ? null : onTime / (onTime + late),
    collectionRate: due === 0 ? null : months.reduce((sum, m) => sum + m.collected, 0) / due,
    collectedVsLastMonth: change(cur.collected, prev?.collected ?? 0),
    profitVsLastMonth: change(cur.profit, prev?.profit ?? 0),
    collectedYearToDate: change(thisYear.income, lastYear.income),
    profitYearToDate: change(thisYear.profit, lastYear.profit),
    perProperty: buildingId
      ? []
      : d.buildings
          .map((b) => ({ building: b.building, summary: profitSummary(tenancies, expenses, keys, b.building.id) }))
          .sort((a, b) => b.summary.profit - a.summary.profit),
  };
}

/** How one listing turns views into tenants: views → contacts → visit requests → visited → moved in. */
export interface ListingInsights {
  views: number;
  contacts: number;
  visitRequests: number;
  visited: number;
  /** Tenants added to the listing's room since it was last posted. */
  movedIn: number;
}
export function listingInsights(p: Pick<Listing, "id" | "totalViews" | "contactCount" | "unitId" | "publishedAt" | "status">, visits: Visit[], tenancies: Tenancy[]): ListingInsights {
  const mine = visits.filter((v) => v.propertyId === p.id);
  return {
    views: p.totalViews,
    contacts: p.contactCount,
    visitRequests: mine.length,
    visited: mine.filter((v) => v.status === "DONE").length,
    movedIn: p.unitId ? tenancies.filter((t) => t.unitId === p.unitId && t.createdAt >= p.publishedAt).length : p.status === "RENTED" ? 1 : 0,
  };
}
/** `part` of `whole`; null when `whole` is 0. */
export const share = (part: number, whole: number) => (whole === 0 ? null : part / whole);

// ───────────── Export reports ─────────────

export interface IncomeRow {
  month: string;
  tenant: string;
  place: string;
  amount: number;
  paidOn: number | null;
}
export interface ExpenseRow {
  date: number;
  category: ExpenseCategory;
  place: string;
  note: string;
  amount: number;
}
export interface DueRow {
  month: string;
  tenant: string;
  place: string;
  amount: number;
}
/** Income, expenses and dues for a month or a year, all properties or one. */
export interface PeriodReport {
  /** "December 2026 · Sunrise PG". */
  title: string;
  months: string[];
  income: IncomeRow[];
  expenses: ExpenseRow[];
  dues: DueRow[];
  totalIncome: number;
  totalExpenses: number;
  totalDues: number;
  profit: number;
}

export function periodReport(d: Dashboard, expenses: Expense[], months: string[], now: number, title: string, buildingId?: string | null): PeriodReport {
  const here = (b: string) => !buildingId || b === buildingId;
  const buildingName = new Map(d.buildings.map((b) => [b.building.id, b.building.name]));
  const unitNames = new Map(d.units.map((u) => [u.unit.id, u.unit.type === "FLAT" ? `Flat ${u.unit.number}` : `Room ${u.unit.number}`]));
  const place = (unitId: string | null, b: string) =>
    [!buildingId && d.buildings.length > 1 ? buildingName.get(b) : undefined, unitId ? unitNames.get(unitId) : undefined].filter((s): s is string => !!s).join(" · ");
  const keys = new Set(months);
  const byMonthThenTenant = <T extends { month: string; tenant: string }>(a: T, b: T) => (a.month !== b.month ? a.month.localeCompare(b.month) : a.tenant.localeCompare(b.tenant));

  const income: IncomeRow[] = d.tenancies
    .filter((t) => here(t.buildingId))
    .flatMap((t) =>
      Object.entries(t.payments)
        .filter(([m]) => keys.has(m))
        .map(([m, amount]) => ({ month: m, tenant: t.name, place: place(t.unitId, t.buildingId), amount, paidOn: t.paidOn[m] ?? null })),
    )
    .sort(byMonthThenTenant);
  const spent: ExpenseRow[] = expenses
    .filter((e) => here(e.buildingId) && keys.has(monthKey(e.date)))
    .sort((a, b) => a.date - b.date)
    .map((e) => ({ date: e.date, category: e.category, place: place(e.unitId, e.buildingId), note: e.note, amount: e.amount }));
  const dues: DueRow[] = d.tenancies
    .filter((t) => here(t.buildingId) && isActive(t))
    .flatMap((t) =>
      unpaidMonths(t, now)
        .filter((m) => keys.has(m))
        .map((m) => ({ month: m, tenant: t.name, place: place(t.unitId, t.buildingId), amount: dueFor(t, m) })),
    )
    .sort(byMonthThenTenant);
  const total = (rows: { amount: number }[]) => rows.reduce((sum, r) => sum + r.amount, 0);
  return { title, months, income, expenses: spent, dues, totalIncome: total(income), totalExpenses: total(spent), totalDues: total(dues), profit: total(income) - total(spent) };
}

/**
 * Quotes cells with commas, quotes or line breaks; a leading = + - @ is neutralised so a
 * spreadsheet never runs a tenant's name as a formula.
 */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && s !== "" && "=+-@".includes(s[0])) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** One CSV with four sections; Excel and Google Sheets open it. */
export function reportCsv(r: PeriodReport, f: { category: (c: ExpenseCategory) => string; month: (m: string) => string; date: (ms: number) => string }): string {
  const lines: string[] = [];
  const row = (...cells: (string | number | null)[]) => lines.push(cells.map(csvCell).join(","));
  row("EasyStay report", r.title);
  row();
  row("Summary", "Amount (Rs.)");
  row("Rent received", r.totalIncome);
  row("Expenses", r.totalExpenses);
  row("Profit", r.profit);
  row("Rent still due", r.totalDues);
  row();
  row("Rent received");
  row("Month", "Tenant", "Room", "Amount (Rs.)", "Marked paid on");
  for (const x of r.income) row(f.month(x.month), x.tenant, x.place, x.amount, x.paidOn === null ? "" : f.date(x.paidOn));
  row();
  row("Expenses");
  row("Date", "Category", "Room", "Note", "Amount (Rs.)");
  for (const x of r.expenses) row(f.date(x.date), f.category(x.category), x.place, x.note, x.amount);
  row();
  row("Rent still due");
  row("Month", "Tenant", "Room", "Amount (Rs.)");
  for (const x of r.dues) row(f.month(x.month), x.tenant, x.place, x.amount);
  return `${lines.join("\n")}\n`;
}

// ───────────── Rent agreement ─────────────

/**
 * What goes into the agreement the owner prints and signs with the tenant: a plain
 * leave-and-licence style template; the owner adds anything local law needs.
 */
export interface AgreementInput {
  ownerName: string;
  ownerAddress: string;
  tenantName: string;
  tenantPhone: string;
  tenantAddress: string;
  propertyName: string;
  propertyAddress: string;
  /** "Room 101 · Bed A". */
  space: string;
  rent: number;
  deposit: number;
  startDate: number;
  /** Length of the agreement (11 months is common). */
  months: number;
  noticeDays: number;
  dueDay: number;
  signingPlace: string;
  extraTerms: string;
}

/** From a tenant record, the owner's details and the place. */
export function agreementFrom(t: Tenancy, b: Building, space: string, ownerName: string, ownerAddress = ""): AgreementInput {
  return {
    ownerName,
    ownerAddress,
    tenantName: t.name,
    tenantPhone: t.phone,
    tenantAddress: "",
    propertyName: b.name,
    propertyAddress: [b.location.houseNumber, b.location.locality, b.location.city, b.location.pinCode].filter((s) => (s ?? "").trim() !== "").join(", "),
    space,
    rent: t.rent,
    deposit: t.deposit,
    startDate: t.joinedAt,
    months: 11,
    noticeDays: 30,
    dueDay: rentDueDay(t),
    signingPlace: b.location.city,
    extraTerms: "",
  };
}

export type AgreementProblem = "owner" | "tenant" | "address" | "rent" | "deposit" | "months" | "notice" | "dueDay" | "terms";
/** What's missing or out of range; empty when the agreement can be made. */
export function agreementProblems(a: AgreementInput): AgreementProblem[] {
  const out: AgreementProblem[] = [];
  if (a.ownerName.trim() === "") out.push("owner");
  if (a.tenantName.trim() === "") out.push("tenant");
  if (a.propertyAddress.trim() === "") out.push("address");
  if (!(a.rent > 0)) out.push("rent");
  if (!(a.deposit >= 0)) out.push("deposit");
  if (!(a.months >= 1 && a.months <= 60)) out.push("months");
  if (!(a.noticeDays >= 0 && a.noticeDays <= 180)) out.push("notice");
  if (!(a.dueDay >= 1 && a.dueDay <= 28)) out.push("dueDay");
  if (a.extraTerms.length > 2000) out.push("terms");
  return out;
}

/**
 * The end of the agreement: `months` after the start, the day before. When that month is too short
 * to have the start's day (11 months from 31 March end in February), it ends on that month's last
 * day and never runs over into the next month.
 */
export function agreementEnd(a: Pick<AgreementInput, "startDate" | "months">): number {
  const s = new Date(a.startDate);
  const lastDay = new Date(s.getFullYear(), s.getMonth() + a.months + 1, 0).getDate();
  // Day 0 (a start on the 1st) is the last day of the month before.
  return new Date(s.getFullYear(), s.getMonth() + a.months, Math.min(s.getDate() - 1, lastDay)).getTime();
}

const ordinalSuffix = (n: number) => (n >= 11 && n <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th");

/** The numbered clauses. `money` formats rupees ("Rs. 7,500"), `date` a day. */
export function agreementClauses(a: AgreementInput, f: { money: (n: number) => string; date: (ms: number) => string }): string[] {
  return [
    `Premises: the Owner lets the Tenant use ${a.space} at ${a.propertyName}, ${a.propertyAddress}, for residence only.`,
    `Period: ${f.date(a.startDate)} to ${f.date(agreementEnd(a))} (${a.months} months). It may be renewed by both in writing.`,
    `Rent: ${f.money(a.rent)} per month, paid by the ${a.dueDay}${ordinalSuffix(a.dueDay)} of each month. Electricity and other charges agreed separately are paid with the rent.`,
    `Security deposit: ${f.money(a.deposit)}, paid to the Owner and returned when the Tenant leaves, less unpaid rent or charges and the cost of damage beyond normal wear and tear.`,
    `Notice: either party may end this agreement by giving ${a.noticeDays} days' notice in writing.`,
    "Use: the Tenant keeps the premises clean, follows the house rules, does not sublet or make structural changes, and does nothing illegal or that disturbs neighbours.",
    "Visits and repairs: the Owner may visit at a reasonable time with notice for inspection or repairs.",
    "On leaving: the Tenant hands back the premises and keys in the condition received, apart from normal wear and tear.",
    ...(a.extraTerms.trim() !== "" ? [a.extraTerms.trim()] : []),
  ];
}
