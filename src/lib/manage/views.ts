/** What the Manage screens show: buildings → units → spaces with their tenants, and rent totals. */
import {
  type Building,
  type Listing,
  type Tenancy,
  type Unit,
  DAY_MS,
  WHOLE_UNIT,
  compareUnits,
  daysOverdue,
  dueFor,
  isActive,
  isPg,
  monthKey,
  occupied,
  rentDueDay,
  spaceTitle,
  tenancyMonths,
  unitName,
  unpaidMonths,
} from "./models";

export type SpaceStatus = "occupied" | "vacant" | "toLet";

export interface SpaceView {
  unitId: string;
  key: string;
  status: SpaceStatus;
  /** Null for a vacant space, and for an occupied one whose tenant record is missing. */
  tenancy: Tenancy | null;
  /** "Bed A", or the unit's own name when it is let as a whole. */
  name: string;
  /** "Room 101 · Bed A". */
  fullName: string;
}

export interface UnitView {
  unit: Unit;
  building: Building;
  listing: Listing | null;
  spaces: SpaceView[];
  /** Former tenants, latest first. */
  past: Tenancy[];
}

export interface BuildingView {
  building: Building;
  /** By floor, then number. */
  units: UnitView[];
}

export interface RentSummary {
  /** This month's rent of everyone whose rent is tracked this month (also tenants who left during it). */
  expected: number;
  /** Received for this month from the same people, so it never passes `expected`. */
  collected: number;
  /** Still due for this month. */
  pending: number;
  /** Unpaid rent of earlier months. */
  overdue: number;
}

/** The header's totals: this month exactly as the month view counts it (`monthRent`), plus what earlier months still owe. */
export function rentSummary(tenancies: Tenancy[], now: number): RentSummary {
  const month = monthKey(now);
  const m = monthRent(tenancies, month, now);
  let overdue = 0;
  for (const t of tenancies) for (const unpaid of unpaidMonths(t, now)) if (unpaid !== month) overdue += dueFor(t, unpaid);
  return { expected: m.expected, collected: m.collected, pending: m.pendingAmount, overdue };
}

/** The rent dashboard for one month, for all properties or one. */
export interface MonthRent {
  month: string;
  /** Rent of everyone whose rent is tracked in the month. */
  expected: number;
  /** Received for the month (also from tenants who have left since). */
  collected: number;
  /** Tenants who haven't paid the month, earliest due day first. */
  pending: Tenancy[];
  /** Tenants who paid the month. */
  paid: Tenancy[];
  pendingAmount: number;
  roomsWithDues: number;
}

export function monthRent(tenancies: Tenancy[], month: string, now: number, buildingId?: string): MonthRent {
  let expected = 0;
  let collected = 0;
  const pending: Tenancy[] = [];
  const paid: Tenancy[] = [];
  for (const t of tenancies) {
    if (buildingId && t.buildingId !== buildingId) continue;
    // Rent is tracked from the month the tenant was added until they left.
    if (!tenancyMonths(t, now).includes(month)) continue;
    expected += dueFor(t, month);
    collected += t.payments[month] ?? 0;
    if (unpaidMonths(t, now).includes(month)) pending.push(t);
    else if (month in t.payments) paid.push(t);
  }
  pending.sort((a, b) => rentDueDay(a) - rentDueDay(b));
  return {
    month,
    expected,
    collected,
    pending,
    paid,
    pendingAmount: pending.reduce((sum, t) => sum + dueFor(t, month), 0),
    roomsWithDues: new Set(pending.map((t) => t.unitId)).size,
  };
}

export interface Dashboard {
  buildings: BuildingView[];
  /** Every tenancy, including tenants who have left. */
  tenancies: Tenancy[];
  rent: RentSummary;
  units: UnitView[];
  spaces: SpaceView[];
  rooms: number;
  beds: number;
  flats: number;
  occupied: number;
  /** Includes spaces that are live online. */
  vacant: number;
  toLet: number;
}

export const countSpaces = (spaces: SpaceView[], s: SpaceStatus) => spaces.filter((x) => x.status === s).length;

function unitView(unit: Unit, building: Building, listing: Listing | null, tenancies: Map<string, Tenancy>, past: Tenancy[]): UnitView {
  const online = listing?.status === "ACTIVE";
  return {
    unit,
    building,
    listing,
    past,
    spaces: Object.entries(unit.beds).map(([key, b]) => ({
      unitId: unit.id,
      key,
      status: occupied(b) ? "occupied" : b.toLet && online ? "toLet" : "vacant",
      tenancy: (b.tenancyId && tenancies.get(b.tenancyId)) || null,
      name: key === WHOLE_UNIT ? unitName(unit) : `Bed ${key}`,
      fullName: spaceTitle(unit, key),
    })),
  };
}

/** Joins the owner's live collections into what the screens show. */
export function joinDashboard(buildings: Building[], units: Unit[], tenancies: Tenancy[], listings: Listing[], now: number): Dashboard {
  const listingById = new Map(listings.map((p) => [p.id, p]));
  const tenancyById = new Map(tenancies.map((t) => [t.id, t]));
  const past = new Map<string, Tenancy[]>();
  for (const t of tenancies) {
    if (!isActive(t)) past.set(t.unitId, [...(past.get(t.unitId) ?? []), t]);
  }
  for (const list of past.values()) list.sort((a, b) => (b.leftAt ?? 0) - (a.leftAt ?? 0));
  const byBuilding = new Map<string, Unit[]>();
  for (const u of units) byBuilding.set(u.buildingId, [...(byBuilding.get(u.buildingId) ?? []), u]);

  const views: BuildingView[] = [...buildings]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((b) => ({
      building: b,
      units: [...(byBuilding.get(b.id) ?? [])]
        .sort(compareUnits)
        .map((u) => unitView(u, b, (u.listingId && listingById.get(u.listingId)) || null, tenancyById, past.get(u.id) ?? [])),
    }));
  const allUnits = views.flatMap((b) => b.units);
  const spaces = allUnits.flatMap((u) => u.spaces);
  const toLet = countSpaces(spaces, "toLet");
  return {
    buildings: views,
    tenancies,
    rent: rentSummary(tenancies, now),
    units: allUnits,
    spaces,
    rooms: allUnits.filter((u) => u.unit.type !== "FLAT").length,
    beds: allUnits.filter((u) => isPg(u.unit)).reduce((n, u) => n + u.spaces.length, 0),
    flats: allUnits.filter((u) => u.unit.type === "FLAT").length,
    occupied: countSpaces(spaces, "occupied"),
    vacant: countSpaces(spaces, "vacant") + toLet,
    toLet,
  };
}

export const findBuilding = (d: Dashboard, id: string) => d.buildings.find((b) => b.building.id === id) ?? null;
export const findUnit = (d: Dashboard, id: string) => d.units.find((u) => u.unit.id === id) ?? null;

// ───────────── What the overview counts ─────────────

/** Everything `t` still owes: every unpaid month's rent and electricity share. */
export const amountOwed = (t: Tenancy, now: number) => unpaidMonths(t, now).reduce((sum, m) => sum + dueFor(t, m), 0);

/** Rent is late: an earlier month is unpaid, or this month's due day has passed. */
export const rentOverdue = (t: Tenancy, now: number) => unpaidMonths(t, now).some((m) => m !== monthKey(now) || daysOverdue(t, m, now) > 0);

/** The unpaid month to settle first: the oldest. Null when the tenant is paid up. */
export const oldestUnpaid = (t: Tenancy, now: number) => unpaidMonths(t, now).at(-1) ?? null;

export interface BuildingStats {
  units: number;
  spaces: number;
  occupied: number;
  /** Live online. */
  toLet: number;
  /** Free and not online. */
  vacant: number;
  unpaidTenants: number;
  unpaidAmount: number;
}

export function buildingStats(b: BuildingView, now: number): BuildingStats {
  const spaces = b.units.flatMap((u) => u.spaces);
  const staying = spaces.flatMap((s) => (s.tenancy && isActive(s.tenancy) ? [s.tenancy] : []));
  const unpaid = staying.filter((t) => unpaidMonths(t, now).length > 0);
  return {
    units: b.units.length,
    spaces: spaces.length,
    occupied: countSpaces(spaces, "occupied"),
    toLet: countSpaces(spaces, "toLet"),
    vacant: countSpaces(spaces, "vacant"),
    unpaidTenants: unpaid.length,
    unpaidAmount: unpaid.reduce((sum, t) => sum + amountOwed(t, now), 0),
  };
}

/** What waits for the owner, as counts. */
export interface Attention {
  /** Tenants whose rent is late. */
  overdueRent: number;
  /** Move-out dates given by tenants that the owner hasn't agreed to yet. */
  noticesToConfirm: number;
  /** Tenants whose move-out day is over but who are still recorded as staying. */
  moveOutsPassed: number;
  /** Tenants leaving within 7 days (today included). */
  leavingSoon: number;
  /** Rooms with spaces on offer whose 15 days ran out. */
  expiredListings: number;
  /** Free spaces that aren't offered online. */
  vacantOffline: number;
}

export function attention(d: Dashboard, now: number): Attention {
  const current = d.tenancies.filter(isActive);
  const notices = current.flatMap((t) => (t.notice ? [t.notice] : []));
  return {
    overdueRent: current.filter((t) => rentOverdue(t, now)).length,
    noticesToConfirm: notices.filter((n) => !n.confirmed).length,
    moveOutsPassed: notices.filter((n) => n.date + DAY_MS <= now).length,
    leavingSoon: notices.filter((n) => n.date + DAY_MS > now && n.date <= now + 7 * DAY_MS).length,
    expiredListings: d.units.filter((u) => u.listing?.status === "EXPIRED" && Object.values(u.unit.beds).some((b) => b.toLet)).length,
    vacantOffline: d.units.reduce((n, u) => n + Object.values(u.unit.beds).filter((b) => !occupied(b) && !b.toLet).length, 0),
  };
}
