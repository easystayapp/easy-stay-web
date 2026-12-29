/**
 * A unit and its online listing always change together, so what seekers see follows occupancy:
 * To-Let beds are live, occupied ones disappear.
 *
 * A port of `_edit`, `_listingFor`, `_describe` and the occupancy use cases in the app's
 * `lib/domain/management_use_cases.dart`. Everything here is pure: it turns what was read in a
 * transaction (UnitSnapshot) into what the transaction writes (UnitEdit). The shared Firestore
 * rules check the result, so the field values must match the app's exactly.
 */
import {
  type Bed,
  type Building,
  DAY_MS,
  type EndReason,
  LISTING_DAYS,
  type Listing,
  ManageError,
  type MoveOutNotice,
  type OwnerContact,
  type PropertyTypeCode,
  type TenantInput,
  type Tenancy,
  type Unit,
  type UnitEdit,
  type UnitSnapshot,
  EMPTY_DEPOSIT,
  appPhone,
  bed,
  bedKeys,
  isFull,
  moveOutDay,
  occupied,
  tenantInputValid,
  toLetCount,
  unitAvailableFrom,
  unitName,
} from "./models";

/** The signed-in person making the edit. */
export interface Editor {
  id: string;
  /** A verified owner with owner tools on. */
  ownerToolsOn: boolean;
  /** Their own numbers and visit hours (users.ownerSettings); null when they have none. */
  settings: { contact: OwnerContact; visitSlots: string[] } | null;
}

export type UnitChange = (s: UnitSnapshot) => Unit;

export interface EditOptions {
  /** Puts the unit's listing online for a fresh 15 days. */
  publish?: boolean;
  /** A tenancy that starts with this edit (read after the change ran). */
  started?: () => Tenancy | null;
  endedId?: string;
  endReason?: EndReason | null;
  notice?: () => [string, MoveOutNotice | null];
  /**
   * The edit frees a bed because this tenant's record is said to be gone: the transaction reads
   * tenancies/{id} and refuses while it is there with no move-out (see tenantStillThere).
   */
  missingTenancyId?: string;
}

const withBeds = (u: Unit, changes: Record<string, Bed>): Unit => ({ ...u, beds: { ...u.beds, ...changes } });

/** Listing details come from the building and unit; counters, dates and status are kept. */
export function describeListing(p: Listing, u: Unit, b: Building, visitSlots?: string[]): Listing {
  return {
    ...p,
    name: `${b.name} · ${unitName(u)}`,
    type: u.type,
    size: u.size,
    rent: u.rent,
    location: b.location,
    gender: b.gender,
    photoUrls: b.photoUrls,
    deposit: u.deposit,
    furnishing: b.furnishing,
    food: b.food,
    amenities: b.amenities,
    electricity: b.electricity,
    description: b.description,
    unitId: u.id,
    visitSlots: visitSlots ?? p.visitSlots,
    foodMenu: b.food ? b.foodMenu : {},
  };
}

const tintOf = (id: string) => [...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 3;

/** The unit's listing after a change; null when there is nothing online to write. */
function listingFor(s: UnitSnapshot, unit: Unit, visitSlots: string[], newId: string, publish: boolean, now: number): Listing | null {
  const existing = s.listing;
  if (!existing && !publish) return null;
  if (publish && existing?.adminBlocked) throw new ManageError("listingBlocked");
  if (publish && s.building.photoUrls.length < 3) throw new ManageError("photosNeeded");
  const base = describeListing(
    existing ?? {
      id: newId,
      ownerId: unit.ownerId,
      name: "",
      type: unit.type,
      size: unit.size,
      rent: unit.rent,
      location: s.building.location,
      gender: s.building.gender,
      photoUrls: [],
      deposit: null,
      furnishing: null,
      food: false,
      amenities: [],
      electricity: null,
      availableFrom: null,
      description: "",
      status: "ACTIVE",
      publishedAt: 0,
      expiresAt: 0,
      totalViews: 0,
      contactCount: 0,
      featuredUntil: 0,
      periodViews: 0,
      tint: tintOf(newId),
      unitId: unit.id,
      availableBeds: null,
      visitSlots: [],
      foodMenu: {},
      adminBlocked: false,
      adminBlockReason: "",
    },
    unit,
    s.building,
    visitSlots,
  );
  const offered = { availableBeds: toLetCount(unit), availableFrom: unitAvailableFrom(unit) };
  if (publish) {
    return { ...base, status: "ACTIVE", publishedAt: now, expiresAt: now + LISTING_DAYS * DAY_MS, periodViews: 0, ...offered };
  }
  // A building that keeps showing full rooms leaves a live listing online, marked Full.
  const keepFull = s.building.showWhenFull && existing?.status === "ACTIVE";
  const status =
    toLetCount(unit) > 0 || (isFull(unit) && keepFull)
      ? base.status // still offered: whatever it was (active, or past its 15 days)
      : isFull(unit)
        ? "RENTED"
        : "PAUSED";
  return { ...base, status, ...offered };
}

/**
 * What one edit of a unit writes. `change` returns the unit after the edit and throws a
 * ManageError to refuse it; it runs inside the transaction, on what was just read.
 */
export function planUnitEdit(s: UnitSnapshot, change: UnitChange, me: Editor, now: number, newListingId: string, opts: EditOptions = {}): UnitEdit {
  const b = s.building;
  const publish = opts.publish ?? false;
  const asOwner = me.ownerToolsOn && b.ownerId === me.id;
  if (!asOwner && !(me.id in b.caretakers)) throw new ManageError("ownerToolsOff");
  // A caretaker puts listings online with the owner's numbers (buildings.ownerContact).
  let contact: OwnerContact | null;
  let visitSlots: string[];
  if (asOwner) {
    if (!me.settings) throw new ManageError("ownerToolsOff");
    contact = me.settings.contact;
    visitSlots = me.settings.visitSlots;
  } else {
    if (!b.ownerContact && publish && !s.listing) throw new ManageError("ownerNumbersMissing");
    contact = b.ownerContact;
    visitSlots = s.listing?.visitSlots ?? [];
  }
  const unit = change(s); // first: it also fills in `started`
  const listing = listingFor(s, unit, visitSlots, newListingId, publish, now);
  const isNew = listing !== null && s.listing === null;
  return {
    unit: isNew ? { ...unit, listingId: listing.id } : unit,
    listing,
    newListing: isNew,
    renewed: publish,
    contact: publish ? contact : null,
    started: opts.started?.() ?? null,
    endedId: opts.endedId ?? null,
    endedAt: now,
    notice: opts.notice?.() ?? null,
    endReason: opts.endReason ?? null,
  };
}

// ───────────── To-Let & occupancy ─────────────

/** Publishes a vacant space (`bedKey` omitted = every vacant space of the unit) for 15 days. */
export const makeToLet = (bedKey?: string): { change: UnitChange; opts: EditOptions } => ({
  opts: { publish: true },
  change: (s) => {
    const vacant = Object.entries(s.unit.beds).filter(([k, b]) => !occupied(b) && (bedKey === undefined || k === bedKey));
    if (vacant.length === 0) throw new ManageError("spaceOccupied");
    return withBeds(s.unit, Object.fromEntries(vacant.map(([k]) => [k, bed({ toLet: true })])));
  },
});

/**
 * Takes a space (`bedKey` omitted = all) off the marketplace; a vacant one stays vacant, an
 * occupied one listed ahead of its move-out is no longer offered.
 */
export const stopToLet = (bedKey?: string): { change: UnitChange; opts: EditOptions } => ({
  opts: {},
  change: (s) =>
    withBeds(
      s.unit,
      Object.fromEntries(
        Object.entries(s.unit.beds)
          .filter(([k, b]) => b.toLet && (bedKey === undefined || k === bedKey))
          .map(([k, b]) => [k, bed({ tenancyId: b.tenancyId })]),
      ),
    ),
});

/**
 * Puts the unit online for 15 days (repost, resume, "Show online as Full"): what is offered
 * stays offered; with nothing offered, every vacant space is. A full room goes online marked
 * Full when its building keeps showing full rooms.
 */
export const relist = (): { change: UnitChange; opts: EditOptions } => ({
  opts: { publish: true },
  change: (s) => {
    const u = s.unit;
    if (toLetCount(u) > 0) return u;
    const vacant = Object.entries(u.beds).filter(([, b]) => !occupied(b));
    if (vacant.length > 0) return withBeds(u, Object.fromEntries(vacant.map(([k]) => [k, bed({ toLet: true })])));
    if (s.building.showWhenFull) return u;
    throw new ManageError("spaceOccupied");
  },
});

/** Marks the space occupied; its online availability goes away in the same write. */
export function addTenant(unitId: string, bedKey: string, t: TenantInput, tenancyId: string, now: number): { change: UnitChange; opts: EditOptions } {
  if (!tenantInputValid(t)) throw new ManageError("invalid");
  let started: Tenancy | null = null;
  return {
    opts: { started: () => started },
    change: (s) => {
      const current = s.unit.beds[bedKey];
      if (!current) throw new ManageError("notFound");
      if (occupied(current)) throw new ManageError("spaceOccupied");
      started = {
        id: tenancyId,
        ownerId: s.unit.ownerId,
        buildingId: s.unit.buildingId,
        unitId,
        bed: bedKey,
        name: t.name.trim(),
        phone: appPhone(t.phone),
        rent: t.rent,
        deposit: t.deposit,
        joinedAt: t.joinedAt,
        createdAt: now,
        leftAt: null,
        payments: {},
        linkedUid: null,
        dueDay: t.dueDay,
        reminderPause: null,
        notice: null,
        paidOn: {},
        paidBy: {},
        updatedBy: null,
        depositRecord: EMPTY_DEPOSIT,
        endReason: null,
        moveInPhotos: [],
        moveOutPhotos: [],
        electricity: {},
        rentLog: [],
        payNotes: {},
      };
      return withBeds(s.unit, { [bedKey]: bed({ tenancyId }) });
    },
  };
}

/** The tenant leaves; `toLet` lists the space again in the same step. */
export const vacate = (t: Tenancy, toLet: boolean, reason?: EndReason | null): { change: UnitChange; opts: EditOptions } => ({
  opts: { publish: toLet, endedId: t.id, endReason: reason ?? (t.notice ? "NOTICE" : null) },
  change: (s) => {
    // Already vacated (e.g. on another device): never touch a newer tenant.
    if (s.unit.beds[t.bed]?.tenancyId !== t.id) throw new ManageError("spaceVacant");
    return withBeds(s.unit, { [t.bed]: bed({ toLet }) });
  },
});

export const TENANT_STILL_THERE = "This tenant's record still exists. Reload the page.";

/**
 * Whether tenancies/{id} (`data`: the document as stored, null when there is none) is a tenant
 * living there now: it exists and no move-out is recorded. A bed can't be freed past such a record.
 */
export const tenantStillThere = (data: Record<string, unknown> | null): boolean => data !== null && (data.leftAt ?? null) === null;

/**
 * A space marked occupied whose tenant record no longer exists becomes vacant again. The record is
 * looked for inside the transaction (`missingTenancyId`): a page that failed to load its tenants
 * shows every bed like this, and those tenants are still there.
 */
export const freeMissingSpace = (bedKey: string, tenancyId: string): { change: UnitChange; opts: EditOptions } => ({
  opts: { missingTenancyId: tenancyId },
  change: (s) => {
    if (s.unit.beds[bedKey]?.tenancyId !== tenancyId) throw new ManageError("spaceVacant");
    return withBeds(s.unit, { [bedKey]: bed() });
  },
});

/** Beds can only be removed (smaller sharing) while they are vacant. */
export function updateUnit(input: {
  floor: number;
  number: string;
  type: PropertyTypeCode;
  size: string;
  rent: number;
  deposit: number | null;
}): { change: UnitChange; opts: EditOptions } {
  if (input.number.trim() === "" || input.rent <= 0) throw new ManageError("invalid");
  return {
    opts: {},
    change: (s) => {
      const keys = bedKeys(input.type, input.size);
      if (Object.entries(s.unit.beds).some(([k, b]) => occupied(b) && !keys.includes(k))) throw new ManageError("spaceOccupied");
      return {
        ...s.unit,
        floor: input.floor,
        number: input.number.trim(),
        type: input.type,
        size: input.size,
        rent: input.rent,
        deposit: input.deposit,
        beds: Object.fromEntries(keys.map((k) => [k, s.unit.beds[k] ?? bed()])),
      };
    },
  };
}

// ───────────── Move-out notice ─────────────

/**
 * The notice the owner records (or changes) for the day `t` moves out; it counts as confirmed.
 * Throws when the day isn't from tomorrow to 90 days ahead.
 */
export function recordedNotice(t: Tenancy, day: Date, now: number): MoveOutNotice {
  const date = moveOutDay(day, now);
  if (date === null) throw new ManageError("invalidMoveOutDate");
  return t.notice ? { ...t.notice, date, confirmed: true } : { date, givenAt: now, byTenant: false, confirmed: true };
}

/**
 * Writes a notice through the unit (and its listing), for a space that is listed ahead of the
 * move-out: `next` says what becomes of the bed.
 */
export const noticeThroughUnit = (t: Tenancy, notice: MoveOutNotice | null, next: (b: Bed) => Bed): { change: UnitChange; opts: EditOptions } => ({
  opts: { notice: () => [t.id, notice] },
  change: (s) => {
    const current = s.unit.beds[t.bed];
    if (!current || current.tenancyId !== t.id) throw new ManageError("spaceVacant");
    return withBeds(s.unit, { [t.bed]: next(current) });
  },
});

/** "List this bed from {move-out date}?": offers the space now, available from that day, for 15 days. Confirms the notice too. */
export function listFromMoveOut(t: Tenancy): { change: UnitChange; opts: EditOptions } {
  const n = t.notice;
  if (!n || t.leftAt !== null) throw new ManageError("notFound");
  return {
    opts: { publish: true, notice: () => [t.id, { ...n, confirmed: true }] },
    change: (s) => {
      if (s.unit.beds[t.bed]?.tenancyId !== t.id) throw new ManageError("spaceVacant");
      return withBeds(s.unit, { [t.bed]: bed({ tenancyId: t.id, toLet: true, from: n.date }) });
    },
  };
}
