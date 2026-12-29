/**
 * Firestore documents ↔ Manage models. A port of the app's `lib/data/firebase_mappers.dart`:
 * the web must write exactly the fields the app writes, because the shared rules check them
 * and the app reads them back.
 */
import {
  AMENITY_CODES,
  type AmenityCode,
  type Bed,
  type Building,
  CONTACT_METHOD_CODES,
  type DepositRecord,
  ELECTRICITY_CODES,
  EMPTY_DEPOSIT,
  END_REASONS,
  FURNISHING_CODES,
  type FoodMenuDoc,
  GENDER_CODES,
  type Invite,
  LISTING_STATUS_CODES,
  type Listing,
  type Location,
  type MoveOutNotice,
  type OwnerContact,
  PROPERTY_TYPE_CODES,
  type RentChange,
  type StayPhoto,
  type Tenancy,
  type Unit,
  VISIT_SLOT_OPTIONS,
  cleanFloors,
  toLetCount,
} from "./models";
// food.ts reads `map` and MEALS from here, but only inside its functions, so the two can import each other.
import { foodPhotosFromFirestore } from "@/lib/stay/food";

export type Doc = Record<string, unknown>;

export const COLLECTIONS = {
  properties: "properties",
  users: "users",
  buildings: "buildings",
  units: "units",
  tenancies: "tenancies",
  invites: "invites",
  rentMonths: "rentMonths",
  planRequests: "planRequests",
  complaints: "complaints",
  notices: "notices",
  away: "away",
  mealSkips: "mealSkips",
  visits: "visits",
  waitlist: "waitlist",
  expenses: "expenses",
  meterReadings: "meterReadings",
  staff: "staff",
  inventory: "inventory",
  tenantDocs: "tenantDocs",
} as const;

export const str = (v: unknown) => (typeof v === "string" ? v : "");
export const strOrNull = (v: unknown) => (typeof v === "string" ? v : null);
export const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null);
export const double = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const map = (v: unknown): Doc => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Doc) : {});
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const strings = (v: unknown) => list(v).filter((x): x is string => typeof x === "string");
export const byCode = <T extends string>(values: readonly T[], v: unknown): T | null => (values.includes(v as T) ? (v as T) : null);
export const intMap = (v: unknown) => Object.fromEntries(Object.entries(map(v)).flatMap(([k, x]) => (int(x) === null ? [] : [[k, int(x)!]])));

export const MENU_DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;
export const MEALS = ["BREAKFAST", "LUNCH", "SNACKS", "DINNER"] as const;

/** Keeps only the days and meals that have items, as the app does. */
export function foodMenuFromFirestore(v: unknown): FoodMenuDoc {
  const m = map(v);
  const out: FoodMenuDoc = {};
  for (const day of MENU_DAYS) {
    const meals: FoodMenuDoc[string] = {};
    for (const [meal, entry] of Object.entries(map(m[day]))) {
      const items = str(map(entry).items);
      if ((MEALS as readonly string[]).includes(meal) && items) meals[meal] = { items, time: str(map(entry).time) };
    }
    if (m[day] !== undefined && typeof m[day] === "object") out[day] = meals;
  }
  return out;
}
export const foodMenuToFirestore = (m: FoodMenuDoc): Doc =>
  Object.fromEntries(Object.entries(m).filter(([, meals]) => Object.keys(meals).length > 0));

const locationToFirestore = (l: Location): Doc => ({
  city: l.city,
  state: l.state,
  locality: l.locality,
  houseNumber: l.houseNumber,
  landmark: l.landmark,
  pinCode: l.pinCode,
  latitude: l.latitude,
  longitude: l.longitude,
});
const locationFromFirestore = (d: Doc): Location => ({
  city: str(d.city),
  locality: str(d.locality),
  state: str(d.state),
  houseNumber: str(d.houseNumber),
  landmark: str(d.landmark),
  pinCode: str(d.pinCode),
  latitude: double(d.latitude),
  longitude: double(d.longitude),
});

const amenitiesIn = (v: unknown) => [...new Set(strings(v).flatMap((a) => byCode(AMENITY_CODES, a) ?? []))] as AmenityCode[];

// ───────────── Listings ─────────────

export function listingToFirestore(p: Listing): Doc {
  return {
    ownerId: p.ownerId,
    name: p.name,
    type: p.type,
    size: p.size,
    rent: p.rent,
    ...locationToFirestore(p.location),
    gender: p.gender,
    photoUrls: p.photoUrls,
    deposit: p.deposit,
    furnishing: p.furnishing,
    food: p.food,
    amenities: p.amenities,
    electricity: p.electricity,
    availableFrom: p.availableFrom,
    description: p.description,
    status: p.status,
    publishedAt: p.publishedAt,
    expiresAt: p.expiresAt,
    totalViews: p.totalViews,
    periodViews: p.periodViews,
    tint: p.tint,
    ...(p.unitId === null ? {} : { unitId: p.unitId }),
    ...(p.availableBeds === null ? {} : { availableBeds: p.availableBeds }),
    visitSlots: p.visitSlots,
    foodMenu: foodMenuToFirestore(p.foodMenu),
  };
}

/** An ACTIVE listing past `now` is reported as EXPIRED even before the Worker's job runs. */
export function listingFromFirestore(id: string, d: Doc, now: number): Listing | null {
  const type = byCode(PROPERTY_TYPE_CODES, d.type);
  if (!type) return null;
  // A status this site doesn't know (or none) is never taken for online: it reads as paused.
  const stored = byCode(LISTING_STATUS_CODES, d.status) ?? "PAUSED";
  const expiresAt = int(d.expiresAt) ?? 0;
  return {
    id,
    ownerId: str(d.ownerId),
    name: str(d.name),
    type,
    size: str(d.size),
    rent: int(d.rent) ?? 0,
    location: locationFromFirestore(d),
    gender: byCode(GENDER_CODES, d.gender) ?? "ANYONE",
    photoUrls: strings(d.photoUrls),
    deposit: int(d.deposit),
    furnishing: byCode(FURNISHING_CODES, d.furnishing),
    food: d.food === true,
    amenities: amenitiesIn(d.amenities),
    electricity: byCode(ELECTRICITY_CODES, d.electricity),
    availableFrom: int(d.availableFrom),
    description: str(d.description),
    status: stored === "ACTIVE" && expiresAt > 0 && expiresAt < now ? "EXPIRED" : stored,
    publishedAt: int(d.publishedAt) ?? 0,
    expiresAt,
    totalViews: int(d.totalViews) ?? 0,
    contactCount: int(d.contactCount) ?? 0,
    featuredUntil: int(d.featuredUntil) ?? 0,
    periodViews: int(d.periodViews) ?? 0,
    tint: int(d.tint) ?? 0,
    unitId: strOrNull(d.unitId),
    availableBeds: int(d.availableBeds),
    visitSlots: strings(d.visitSlots).filter((s) => (VISIT_SLOT_OPTIONS as readonly string[]).includes(s)),
    foodMenu: foodMenuFromFirestore(d.foodMenu),
    adminBlocked: d.adminBlocked === true,
    adminBlockReason: str(d.adminBlockReason),
  };
}

export const contactToFirestore = (c: OwnerContact, ownerId: string): Doc => ({
  phone: c.phone,
  whatsapp: c.whatsapp,
  method: c.method,
  ownerId,
});

/** users/{uid}.ownerSettings → the numbers and visit hours a new listing starts with. */
export function ownerSettingsFromFirestore(v: unknown): { contact: OwnerContact; visitSlots: string[] } | null {
  if (v === null || typeof v !== "object") return null;
  const m = map(v);
  return {
    contact: {
      phone: str(m.contactNumber),
      whatsapp: strOrNull(m.whatsappNumber),
      method: byCode(CONTACT_METHOD_CODES, m.contactMethod) ?? "BOTH",
    },
    visitSlots: strings(m.visitSlots),
  };
}

// ───────────── Buildings ─────────────

/** Saved with merge: tenantUids, members, the food menu and the food photos have their own writers and must survive an edit. */
export const buildingToFirestore = (b: Building): Doc => ({
  ownerId: b.ownerId,
  name: b.name,
  kind: b.kind,
  ...locationToFirestore(b.location),
  gender: b.gender,
  photoUrls: b.photoUrls,
  furnishing: b.furnishing,
  food: b.food,
  amenities: b.amenities,
  electricity: b.electricity,
  description: b.description,
  floors: b.floors.map((f) => ({ floor: f.floor, rooms: f.rooms })),
  createdAt: b.createdAt,
  showWhenFull: b.showWhenFull,
});

export function buildingFromFirestore(id: string, d: Doc): Building | null {
  const kind = byCode(["PG", "FLATS"] as const, d.kind);
  if (!kind) return null;
  const members = map(d.members);
  const names = map(d.memberNames);
  const c = map(d.ownerContact);
  return {
    id,
    ownerId: str(d.ownerId),
    name: str(d.name),
    kind,
    location: locationFromFirestore(d),
    gender: byCode(GENDER_CODES, d.gender) ?? "ANYONE",
    photoUrls: strings(d.photoUrls),
    furnishing: byCode(FURNISHING_CODES, d.furnishing),
    food: d.food === true,
    amenities: amenitiesIn(d.amenities),
    electricity: byCode(ELECTRICITY_CODES, d.electricity),
    description: str(d.description),
    floors: cleanFloors(
      list(d.floors).flatMap((f) => {
        const floor = int(map(f).floor);
        const rooms = int(map(f).rooms);
        return floor === null || rooms === null ? [] : [{ floor, rooms }];
      }),
    ),
    createdAt: int(d.createdAt) ?? 0,
    showWhenFull: d.showWhenFull === true,
    foodMenu: foodMenuFromFirestore(d.foodMenu),
    foodPhotos: foodPhotosFromFirestore(d.foodPhotos),
    caretakers: Object.fromEntries(Object.entries(members).flatMap(([uid, role]) => (role === "caretaker" ? [[uid, str(names[uid])]] : []))),
    caretakerEmails: strings(d.memberEmails),
    ownerContact: str(c.phone)
      ? { phone: str(c.phone), whatsapp: strOrNull(c.whatsapp), method: byCode(CONTACT_METHOD_CODES, c.method) ?? "BOTH" }
      : null,
    ownerName: str(d.ownerName),
    teamUntil: int(d.teamUntil) ?? 0,
    electricityRate: int(d.electricityRate) ?? 0,
  };
}

// ───────────── Units ─────────────

export const unitToFirestore = (u: Unit): Doc => ({
  ownerId: u.ownerId,
  buildingId: u.buildingId,
  floor: u.floor,
  number: u.number,
  type: u.type,
  size: u.size,
  rent: u.rent,
  deposit: u.deposit,
  listingId: u.listingId,
  beds: Object.fromEntries(
    Object.entries(u.beds).map(([k, b]) => [k, { tenancyId: b.tenancyId, toLet: b.toLet, ...(b.from === null ? {} : { from: b.from }) }]),
  ),
  // Checked by firestore.rules: a managed listing can only go live while this is above 0.
  toLetCount: toLetCount(u),
});

export function unitFromFirestore(id: string, d: Doc): Unit | null {
  const type = byCode(PROPERTY_TYPE_CODES, d.type);
  if (!type) return null;
  const beds = map(d.beds);
  const out: Record<string, Bed> = {};
  for (const k of Object.keys(beds).sort()) {
    const b = map(beds[k]);
    const tenancyId = strOrNull(b.tenancyId);
    // `from` is only meaningful while occupied (listed ahead of the move-out).
    out[k] = { tenancyId, toLet: b.toLet === true, from: tenancyId === null ? null : int(b.from) };
  }
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    floor: int(d.floor) ?? 0,
    number: str(d.number),
    type,
    size: str(d.size),
    rent: int(d.rent) ?? 0,
    deposit: int(d.deposit),
    listingId: strOrNull(d.listingId),
    beds: out,
  };
}

// ───────────── Tenancies ─────────────

/**
 * reminderPause, notice, depositRecord, paidOn, paidBy, rentLog and endReason have their own
 * writes, so editing details never undoes one.
 */
export const tenancyToFirestore = (t: Tenancy): Doc => ({
  ownerId: t.ownerId,
  buildingId: t.buildingId,
  unitId: t.unitId,
  bed: t.bed,
  name: t.name,
  phone: t.phone,
  rent: t.rent,
  deposit: t.deposit,
  joinedAt: t.joinedAt,
  createdAt: t.createdAt,
  leftAt: t.leftAt,
  payments: t.payments,
  ...(t.dueDay === null ? {} : { dueDay: t.dueDay }),
  ...(t.updatedBy === null ? {} : { updatedBy: t.updatedBy }),
});

/** tenancies.rentLog: appended (arrayUnion) with every payments change; the rules refuse edits. */
export const rentChangeToFirestore = (c: RentChange): Doc => ({ month: c.month, paid: c.paid, amount: c.amount, by: c.by, at: c.at });

const rentLogFromFirestore = (v: unknown): RentChange[] =>
  list(v).flatMap((x) => {
    const c = map(x);
    const at = int(c.at);
    return typeof c.month === "string" && typeof c.paid === "boolean" && at !== null
      ? [{ month: c.month, paid: c.paid, amount: int(c.amount), by: str(c.by), at }]
      : [];
  });

const stayPhotosFromFirestore = (v: unknown): StayPhoto[] =>
  list(v).flatMap((x) => {
    const p = map(x);
    return typeof p.url === "string" ? [{ url: p.url, at: int(p.at) ?? 0, byTenant: p.by === "TENANT", uid: str(p.uid) }] : [];
  });

export const depositRecordToFirestore = (r: DepositRecord): Doc => ({
  receivedAt: r.receivedAt,
  deductions: r.deductions.map((d) => ({ amount: d.amount, reason: d.reason, at: d.at })),
  returned: r.returned,
  returnedAt: r.returnedAt,
});

function depositRecordFromFirestore(v: unknown): DepositRecord {
  if (v === null || typeof v !== "object") return EMPTY_DEPOSIT;
  const m = map(v);
  return {
    receivedAt: int(m.receivedAt),
    deductions: list(m.deductions).flatMap((x) => {
      const d = map(x);
      const amount = int(d.amount);
      return amount === null ? [] : [{ amount, reason: str(d.reason), at: int(d.at) ?? 0 }];
    }),
    returned: int(m.returned),
    returnedAt: int(m.returnedAt),
  };
}

export const noticeToFirestore = (n: MoveOutNotice | null): Doc | null =>
  n === null ? null : { date: n.date, givenAt: n.givenAt, by: n.byTenant ? "TENANT" : "OWNER", confirmed: n.confirmed };

/**
 * A tenancy as stored, or null when it has neither a move-in nor a created date: read as 0 those
 * would make hundreds of "unpaid months" since 1970. One missing date is read from the other.
 */
export function tenancyOrNull(id: string, d: Doc): Tenancy | null {
  return int(d.joinedAt) === null && int(d.createdAt) === null ? null : tenancyFromFirestore(id, d);
}

/**
 * Every caller that lists tenancies should use `tenancyOrNull` and skip the nulls. This one always
 * answers (for code that already holds one document): with both dates missing they read as 0.
 */
export function tenancyFromFirestore(id: string, d: Doc): Tenancy {
  const stored = int(d.dueDay);
  const pause = map(d.reminderPause);
  const notice = map(d.notice);
  const joined = int(d.joinedAt);
  const created = int(d.createdAt);
  // Without a move-in day the app and the Worker count rent as due on the 1st; so does this site,
  // while showing the day the tenant was added as the move-in.
  const dueDay = stored === null && joined === null && created !== null ? 1 : stored;
  return {
    id,
    ownerId: str(d.ownerId),
    buildingId: str(d.buildingId),
    unitId: str(d.unitId),
    bed: str(d.bed),
    name: str(d.name),
    phone: str(d.phone),
    rent: int(d.rent) ?? 0,
    deposit: int(d.deposit) ?? 0,
    joinedAt: joined ?? created ?? 0,
    createdAt: created ?? joined ?? 0,
    leftAt: int(d.leftAt),
    payments: intMap(d.payments),
    // Written by the Worker only; tenancyToFirestore leaves it out.
    linkedUid: strOrNull(d.linkedUid),
    dueDay: dueDay !== null && dueDay >= 1 && dueDay <= 28 ? dueDay : null,
    reminderPause: int(pause.until) !== null ? { reason: str(pause.reason), until: int(pause.until)! } : null,
    paidOn: intMap(d.paidOn),
    paidBy: Object.fromEntries(Object.entries(map(d.paidBy)).filter((e): e is [string, string] => typeof e[1] === "string")),
    updatedBy: strOrNull(d.updatedBy),
    depositRecord: depositRecordFromFirestore(d.depositRecord),
    endReason: byCode(END_REASONS, d.endReason),
    moveInPhotos: stayPhotosFromFirestore(d.moveInPhotos),
    moveOutPhotos: stayPhotosFromFirestore(d.moveOutPhotos),
    electricity: intMap(d.electricity),
    rentLog: rentLogFromFirestore(d.rentLog),
    payNotes: Object.fromEntries(
      Object.entries(map(d.payNotes)).flatMap(([month, v]) => {
        const n = map(v);
        return typeof n.text === "string" && n.text !== "" ? [[month, { text: n.text, by: str(n.by), at: int(n.at) ?? 0 }]] : [];
      }),
    ),
    notice:
      int(notice.date) !== null
        ? { date: int(notice.date)!, givenAt: int(notice.givenAt) ?? 0, byTenant: notice.by === "TENANT", confirmed: notice.confirmed === true }
        : null,
  };
}

// ───────────── Invites ─────────────

export const inviteToFirestore = (i: Invite): Doc => ({
  ownerId: i.ownerId,
  tenancyId: i.tenancyId,
  buildingId: i.buildingId,
  createdAt: i.createdAt,
  expiresAt: i.expiresAt,
});

export const inviteFromFirestore = (code: string, d: Doc): Invite => ({
  code,
  ownerId: str(d.ownerId),
  tenancyId: str(d.tenancyId),
  buildingId: str(d.buildingId),
  createdAt: int(d.createdAt) ?? 0,
  expiresAt: int(d.expiresAt) ?? 0,
  usedBy: strOrNull(d.usedBy),
});
