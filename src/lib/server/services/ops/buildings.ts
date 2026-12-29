/**
 * The team's view of owners' PGs and buildings. Read-only: rooms, tenancies and complaints
 * belong to the app (owners and caretakers change them there), so this reads them with the
 * Admin SDK and joins them exactly as the owner's own dashboard does (`joinDashboard`), which
 * keeps occupancy and rent figures identical on both sides.
 *
 * The one write is blocking every listing of a building, which is the listing block of admin
 * guide §4.2 applied to each of its listings (adminBlocked + a reason the owner reads). The
 * Worker pauses them and tells the owner. Tenants and rent keep working: a block only takes
 * rooms off EasyStay search.
 *
 * Months and rent days are India's, whatever zone the server runs in (see `india` below), so
 * the first hours of a month count the way owners see them and as the tenants directory does.
 */
import { DomainError } from "@/lib/domain/errors";
import { type Complaint, complaintFromFirestore, complaintIsOpen, complaintWaiting } from "@/lib/manage/community";
import { buildingFromFirestore, listingFromFirestore, tenancyOrNull, unitFromFirestore } from "@/lib/manage/mappers";
import { type Building, type Listing, type Tenancy, type Unit, dueFor, isActive, isLinked, monthKey, unitName, unpaidMonths } from "@/lib/manage/models";
import { type BuildingView, buildingStats, joinDashboard, monthRent } from "@/lib/manage/views";
import type { AdminBuildingDetail, AdminBuildingRow, AdminCappedList, AdminComplaintRow, AdminRoom, AdminTenancyRow } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories, Where } from "../../repositories/types";
import { setListingBlock } from "./admin-listings";
import { LIST_LIMIT } from "./directory";
import { audit, requireAdmin } from "./guard";
import { listingRow, ms, planOf, propertiesRaw, str, text, usersRaw, webLink, type Raw } from "./team-shared";

/** Firestore takes at most 30 values in an `in` filter. */
const IN_LIMIT = 30;

const chunks = <T>(xs: T[], n = IN_LIMIT): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/**
 * Rows read per batch. A query without a limit stops at 50, which would quietly drop rooms and
 * tenants of a big PG; 30 buildings with 5,000 rooms or stays between them is far past today's.
 */
const PER_BATCH = 5000;

/** Every document of `path` whose `field` is one of `values`, in batches of 30. */
async function whereIn(repos: Repositories, path: string, field: string, values: string[]): Promise<Raw[]> {
  const unique = [...new Set(values.filter(Boolean))];
  const pages = await Promise.all(chunks(unique).map((part) => repos.docs<Raw>(path).query({ where: [[field, "in", part]], limit: PER_BATCH })));
  return pages.flat();
}

const parse = <T>(rows: Raw[], fn: (id: string, d: Raw) => T | null): T[] => rows.flatMap((r) => fn(r.id, r) ?? []);

const IST_MS = 5.5 * 3_600_000;

/**
 * `at`, moved so that this process's own calendar reads for it what India's reads at `at`. The
 * rent maths shared with the owner's dashboard (`@/lib/manage`) takes months and days off the
 * local clock: India's in an owner's browser, but UTC on the server, where 00:00 to 05:30 on the
 * 1st in India is still the month before. Exact wherever the local zone keeps one offset all
 * year (UTC in production, India on a developer's machine). Only for that maths: never shown.
 */
const india = (at: number) => at + IST_MS + new Date(at).getTimezoneOffset() * 60_000;

/** A tenancy with the dates the rent maths reads (months tracked, rent day) on India's calendar. */
const onIndiaClock = (t: Tenancy): Tenancy => ({ ...t, joinedAt: india(t.joinedAt), createdAt: india(t.createdAt), leftAt: t.leftAt === null ? null : india(t.leftAt) });

interface Loaded {
  /** Their spaces hold the `clock` tenancies: read counts and names from them, not dates. */
  views: BuildingView[];
  tenancies: Tenancy[];
  /** The same tenancies on India's calendar, for the shared rent maths. */
  clock: Tenancy[];
  complaints: Complaint[];
  listingsRaw: Raw[];
  owners: Map<string, Raw>;
}

/** The buildings and everything the owner's dashboard joins to them. */
async function load(repos: Repositories, buildingRows: Raw[], now: number): Promise<Loaded> {
  const buildings = parse<Building>(buildingRows, buildingFromFirestore);
  const ids = buildings.map((b) => b.id);
  const [unitRows, tenancyRows, complaintRows, ownerRows] = await Promise.all([
    whereIn(repos, "units", "buildingId", ids),
    whereIn(repos, "tenancies", "buildingId", ids),
    whereIn(repos, "complaints", "buildingId", ids),
    usersRaw(repos).getMany([...new Set(buildings.map((b) => b.ownerId).filter(Boolean))]),
  ]);
  const units = parse<Unit>(unitRows, unitFromFirestore);
  // A room's listing is the one it keeps reusing (unit.listingId); look for strays by unitId too.
  const listingIds = units.map((u) => u.listingId).filter((v): v is string => v !== null);
  const [byId, byUnit] = await Promise.all([
    propertiesRaw(repos).getMany([...new Set(listingIds)]),
    whereIn(repos, "properties", "unitId", units.map((u) => u.id)),
  ]);
  const listingsRaw = [...new Map([...byId, ...byUnit].map((p) => [p.id, p])).values()];
  const listings = parse<Listing>(listingsRaw, (id, d) => listingFromFirestore(id, d, now));
  // A record with neither a move-in nor a created date is left out: it would owe rent since 1970.
  const tenancies = tenancyRows.flatMap((r) => tenancyOrNull(r.id, r) ?? []);
  const clock = tenancies.map(onIndiaClock);
  const { buildings: views } = joinDashboard(buildings, units, clock, listings, india(now));
  return {
    views,
    tenancies,
    clock,
    complaints: parse<Complaint>(complaintRows, complaintFromFirestore),
    listingsRaw,
    owners: new Map(ownerRows.map((o) => [o.id, o])),
  };
}

function rowOf(v: BuildingView, l: Loaded, now: number): AdminBuildingRow {
  const b = v.building;
  const at = india(now);
  const s = buildingStats(v, at);
  const owner = l.owners.get(b.ownerId) ?? null;
  const staying = l.tenancies.filter((t) => t.buildingId === b.id && isActive(t));
  const rent = monthRent(l.clock, monthKey(at), at, b.id);
  const complaints = l.complaints.filter((c) => c.buildingId === b.id);
  const unitIds = new Set(v.units.map((u) => u.unit.id));
  const listings = l.listingsRaw.filter((p) => unitIds.has(String(p.unitId ?? "")));
  return {
    id: b.id,
    name: b.name,
    kind: b.kind,
    city: b.location.city,
    locality: b.location.locality,
    ownerId: b.ownerId,
    ownerName: str(owner?.name) ?? (b.ownerName || null),
    ownerPhone: str(owner?.phone),
    ownerRole: str(owner?.role),
    ownerPlan: planOf(owner),
    ownerTrialEndsAt: ms(owner?.trialEndsAt),
    caretakers: Object.keys(b.caretakers).length,
    invites: b.caretakerEmails.length,
    teamUntil: b.teamUntil,
    rooms: s.units,
    spaces: s.spaces,
    occupied: s.occupied,
    toLet: s.toLet,
    vacant: s.vacant,
    staying: staying.length,
    onApp: staying.filter(isLinked).length,
    unpaidTenants: s.unpaidTenants,
    unpaidAmount: s.unpaidAmount,
    expected: rent.expected,
    collected: rent.collected,
    openComplaints: complaints.filter(complaintIsOpen).length,
    waitingComplaints: complaints.filter(complaintWaiting).length,
    listings: listings.length,
    liveListings: listings.filter((p) => p.status === "ACTIVE" && p.adminBlocked !== true && (ms(p.expiresAt) ?? Infinity) > now).length,
    blockedListings: listings.filter((p) => p.adminBlocked === true).length,
    createdAt: b.createdAt,
  };
}

/** GET /api/admin/buildings[?owner=uid]: every PG and building, newest first (at most 200). */
export async function listBuildings(
  repos: Repositories,
  auth: AuthUser,
  { owner, now = Date.now() }: { owner?: string | null; now?: number } = {},
): Promise<AdminCappedList<AdminBuildingRow>> {
  await requireAdmin(repos, auth);
  const where: Where[] = owner ? [["ownerId", "==", owner]] : [];
  const rows = await repos.docs<Raw>("buildings").query({ where, limit: LIST_LIMIT + 1 });
  const page = rows.slice(0, LIST_LIMIT);
  const l = await load(repos, page, now);
  const items = l.views.map((v) => rowOf(v, l, now)).sort((a, b) => b.createdAt - a.createdAt || a.name.localeCompare(b.name));
  return { items, capped: rows.length > LIST_LIMIT };
}

function tenancyRow(t: Tenancy, building: Building, rooms: Map<string, Unit>, ownerName: string | null, now: number): AdminTenancyRow {
  const unit = rooms.get(t.unitId);
  return {
    id: t.id,
    name: t.name,
    phone: t.phone || null,
    ownerId: t.ownerId,
    ownerName,
    buildingId: building.id,
    building: building.name,
    unit: unit ? unit.number : null,
    bed: t.bed || null,
    rent: t.rent,
    deposit: t.deposit,
    joinedAt: t.joinedAt || null,
    leftAt: t.leftAt,
    dueDay: t.dueDay ?? (t.joinedAt ? Math.min(28, new Date(india(t.joinedAt)).getDate()) : null),
    linkedUid: t.linkedUid,
    notice: t.notice ? { date: t.notice.date, byTenant: t.notice.byTenant, confirmed: t.notice.confirmed } : null,
    unpaid: unpaidMonths(onIndiaClock(t), india(now)),
    endReason: t.endReason,
  };
}

/** GET /api/admin/buildings/{id}: one building with its rooms, tenants, complaints and listings. */
export async function getBuilding(repos: Repositories, auth: AuthUser, id: string, { now = Date.now() }: { now?: number } = {}): Promise<AdminBuildingDetail> {
  await requireAdmin(repos, auth);
  const raw = await repos.docs<Raw>("buildings").get(id);
  if (!raw) throw new DomainError("not_found", "Building not found.");
  const l = await load(repos, [raw], now);
  const v = l.views[0];
  if (!v) throw new DomainError("not_found", "This building’s record can’t be read.");
  const b = v.building;
  const row = rowOf(v, l, now);
  const at = india(now);
  const month = monthKey(at);
  const rent = monthRent(l.clock, month, at, b.id);
  const units = new Map(v.units.map((u) => [u.unit.id, u.unit]));
  const tenancyById = new Map(l.tenancies.map((t) => [t.id, t]));
  const staying = l.tenancies.filter((t) => isActive(t)).sort((a, b) => b.joinedAt - a.joinedAt);
  const overdue = l.clock.filter((t) => isActive(t)).reduce((sum, t) => sum + unpaidMonths(t, at).filter((m) => m !== month).reduce((s, m) => s + dueFor(t, m), 0), 0);

  const rooms: AdminRoom[] = v.units.map((u) => ({
    id: u.unit.id,
    name: unitName(u.unit),
    floor: u.unit.floor,
    type: u.unit.type,
    rent: u.unit.rent,
    listingId: u.listing?.id ?? u.unit.listingId,
    // The bed's own tenant id, also when the record didn't load (incomplete or gone): the console then says so instead of showing a free bed.
    spaces: u.spaces.map((s) => ({ key: s.key, name: s.name, status: s.status, tenancyId: s.tenancy?.id ?? u.unit.beds[s.key]?.tenancyId ?? null, tenant: s.tenancy?.name ?? null })),
  }));

  const complaints: AdminComplaintRow[] = l.complaints
    .sort((a, c) => (complaintIsOpen(c) ? 1 : 0) - (complaintIsOpen(a) ? 1 : 0) || c.updatedAt - a.updatedAt)
    .map((c) => {
      const unit = units.get(c.unitId);
      return {
        id: c.id,
        category: c.category,
        status: c.status,
        text: c.text,
        aboutCaretaker: c.aboutCaretaker,
        tenant: tenancyById.get(c.tenancyId)?.name ?? null,
        room: unit ? unitName(unit) : null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        resolvedAt: c.resolvedAt,
        waiting: complaintWaiting(c),
      };
    });

  const location = b.location;
  return {
    building: {
      ...row,
      gender: b.gender,
      food: b.food,
      address: [location.houseNumber, location.landmark, location.locality, location.city, location.pinCode].filter(Boolean).join(", "),
      photo: webLink(b.photoUrls[0]),
      floors: b.floors,
      pending: rent.pendingAmount,
      overdue,
      month,
    },
    caretakers: Object.entries(b.caretakers).map(([uid, name]) => ({ uid, name: name || "Caretaker" })),
    invites: b.caretakerEmails,
    rooms,
    tenants: staying.map((t) => tenancyRow(t, b, units, row.ownerName, now)),
    pastTenants: l.tenancies.length - staying.length,
    complaints,
    listings: l.listingsRaw.map(listingRow).sort((a, c) => Number(c.adminBlocked) - Number(a.adminBlocked) || a.name.localeCompare(c.name)),
  };
}

/**
 * POST /api/admin/buildings/{id}/block { reason }: blocks every listing of the building that
 * isn't blocked yet, with one reason the owner reads. Listings already blocked keep their own
 * reason (changing it would tell the owner again). Unblocking stays per listing.
 */
export async function blockBuildingListings(repos: Repositories, auth: AuthUser, id: string, body: { reason?: unknown }, { now = Date.now() }: { now?: number } = {}) {
  await requireAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Give a reason the owner will read.", { reason: "required" });
  const raw = await repos.docs<Raw>("buildings").get(id);
  if (!raw) throw new DomainError("not_found", "Building not found.");
  const l = await load(repos, [raw], now);
  const open = l.listingsRaw.filter((p) => p.adminBlocked !== true);
  if (l.listingsRaw.length === 0) throw new DomainError("invalid_input", "This building has no listings to block. Block the owner to stop them listing.");
  for (const p of open) await setListingBlock(repos, auth, p.id, { blocked: true, reason });
  await audit(repos, { actorId: auth.uid, action: "building.block", targetType: "building", targetId: id, before: { listings: l.listingsRaw.length, blocked: l.listingsRaw.length - open.length }, after: { listings: open.length }, note: reason });
  return { blocked: open.length, already: l.listingsRaw.length - open.length };
}
