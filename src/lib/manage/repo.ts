/**
 * Buildings, units and tenancies in Firestore, through the client SDK under the shared security
 * rules: the same path the app uses, so both follow one rulebook.
 *
 * A port of the app's `lib/data/firebase_management_repository.dart` plus the parts of
 * `ManagementUseCases` that need data. It takes the Firestore instance, so the same code runs in
 * the browser and, in tests, against the emulator with the real rules.
 */
import {
  FieldPath,
  type Firestore,
  type Unsubscribe,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  type EditOptions,
  type Editor,
  type UnitChange,
  addTenant,
  describeListing,
  freeMissingSpace,
  listFromMoveOut,
  makeToLet,
  noticeThroughUnit,
  planUnitEdit,
  recordedNotice,
  relist,
  stopToLet,
  updateUnit,
  vacate,
} from "./edit";
import {
  EMAIL_PATTERN,
  type HouseInfo,
  MAX_CARETAKER_INVITES,
  MAX_HOUSE_WIFIS,
  type RemindResult,
  type RentMonth,
  UPI_ID_PATTERN,
  cleanHouseInfo,
  depositRecordValid,
  houseInfoFromFirestore,
  houseInfoToFirestore,
  houseInfoValid,
  newInviteCode,
  pauseDay,
  rentMonthFromFirestore,
} from "./extras";
import {
  COLLECTIONS,
  type Doc,
  buildingFromFirestore,
  buildingToFirestore,
  contactToFirestore,
  depositRecordToFirestore,
  foodMenuToFirestore,
  inviteFromFirestore,
  inviteToFirestore,
  listingFromFirestore,
  listingToFirestore,
  noticeToFirestore,
  ownerSettingsFromFirestore,
  rentChangeToFirestore,
  tenancyFromFirestore,
  tenancyToFirestore,
  unitFromFirestore,
  unitToFirestore,
} from "./mappers";
import {
  type Bed,
  type Building,
  type BuildingKind,
  type DepositRecord,
  type EndReason,
  type FoodMenuDoc,
  INVITE_MS,
  type Invite,
  type Listing,
  MAX_PAY_NOTE,
  MAX_TENANTS_PER_BUILDING,
  ManageError,
  type MoveOutNotice,
  type PropertyTypeCode,
  type TenantInput,
  type Tenancy,
  type Unit,
  appPhone,
  bed,
  bedKeys,
  cleanFloors,
  dueFor,
  isEmpty,
  isFull,
  TENANT_LIMIT_MESSAGE,
  tenantInputValid,
  tenantsInBuilding,
  toLetCount,
} from "./models";
import { type Entitlement, type PlanRequest, type PlanTier, entitlementFromUser } from "./plans";
import { type FoodPhotos, foodPhotosToFirestore } from "@/lib/stay/food";

/** What the owner fills in for a building. Photos are already-uploaded URLs. */
export interface BuildingInput {
  name: string;
  location: Building["location"];
  gender: Building["gender"];
  photoUrls: string[];
  furnishing: Building["furnishing"];
  food: boolean;
  amenities: Building["amenities"];
  electricity: Building["electricity"];
  description: string;
}

/** Building details needed before it can be saved; photos can be added later. */
export function buildingInputErrors(d: BuildingInput): Partial<Record<"name" | "city" | "locality" | "houseNumber" | "pinCode", string>> {
  return {
    ...(d.name.trim() === "" ? { name: "Give the property a name." } : {}),
    ...(d.location.city === "" ? { city: "Choose a city." } : {}),
    ...(d.location.locality === "" ? { locality: "Choose a locality." } : {}),
    ...(d.location.houseNumber.trim() === "" ? { houseNumber: "Enter the building or house number." } : {}),
    ...(/^[1-9][0-9]{5}$/.test(d.location.pinCode) ? {} : { pinCode: "Enter a 6-digit PIN code." }),
  };
}

/** The signed-in owner's plan and listing numbers. */
export interface Account {
  entitlement: Entitlement;
  settings: ReturnType<typeof ownerSettingsFromFirestore>;
}

export interface OwnerData {
  buildings: Building[];
  units: Unit[];
  tenancies: Tenancy[];
  listings: Listing[];
}

/**
 * What the signed-in person manages: everything they own (`owner`; null unless they are a verified
 * owner) and the buildings they look after for other owners as a caretaker (`cared`, building ids).
 */
export interface Scope {
  owner: string | null;
  cared: string[];
}
export const ownerScope = (owner: string): Scope => ({ owner, cared: [] });
/** Changes exactly when what the scope covers changes: the key of a live list read for it. */
export const scopeKey = (s: Scope) => `${s.owner ?? ""}|${s.cared.join(",")}`;

/** The buildings someone looks after for other owners. */
export interface Caretaking {
  /** The owner's free trial or Pro plan runs: these can be managed. */
  working: Building[];
  /** The owner's plan lapsed: listed, but nothing in them can be read or changed for now. */
  paused: Building[];
}

/** A place an owner invited the signed-in person (by their email) to look after. */
export interface CaretakerInvite {
  buildingId: string;
  name: string;
  area: string;
  ownerName: string;
}

/**
 * The invites waiting for the signed-in person. `blockedAsTenant`: they live in a place as a tenant,
 * so the Worker would refuse to accept any of them until that stay ends (the invites still show).
 */
export interface CaretakerInvites {
  invites: CaretakerInvite[];
  blockedAsTenant: boolean;
}

/** Why someone living in a place as a tenant can't accept a caretaker invite. */
export const TENANT_CANT_CARETAKE = "You’re living in a place as a tenant on EasyStay, so you can’t also be a caretaker. You can accept once your stay ends.";

/** The Worker's answer to caretaker_invites: the well-formed invites, and whether accepting is blocked. */
export function caretakerInvitesFrom(r: Record<string, unknown>): CaretakerInvites {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const invites = (Array.isArray(r.invites) ? r.invites : []).flatMap((i: unknown) => {
    const d = (typeof i === "object" && i !== null ? i : {}) as Record<string, unknown>;
    return text(d.buildingId) === "" ? [] : [{ buildingId: text(d.buildingId), name: text(d.name), area: text(d.area), ownerName: text(d.ownerName) }];
  });
  return { invites, blockedAsTenant: r.blocked === "tenant" };
}

type Live<T> = (onData: (all: T[]) => void, onError: (e: Error) => void) => Unsubscribe;

/**
 * Several live lists as one: calls back once every part has answered, then on each change. A part
 * that fails (a place whose owner's plan just lapsed) counts as empty, so the rest still shows.
 */
export function mergeLive<T>(parts: Live<T>[], onData: (all: T[]) => void, onError: (e: Error) => void): Unsubscribe {
  if (parts.length === 0) {
    onData([]);
    return () => {};
  }
  const got: (T[] | undefined)[] = parts.map(() => undefined);
  const emit = () => {
    if (got.every((g) => g !== undefined)) onData(got.flatMap((g) => g ?? []));
  };
  const stops = parts.map((part, i) =>
    part(
      (all) => {
        got[i] = all;
        emit();
      },
      (e) => {
        got[i] = [];
        onError(e);
        emit();
      },
    ),
  );
  return () => stops.forEach((stop) => stop());
}

export interface ManageRepoDeps {
  db: Firestore;
  /** The signed-in person; every tenancy write records them as updatedBy (the rules check it). */
  uid: () => string | null;
  now: () => number;
  /**
   * Tells the EasyStay Worker what changed, after the write succeeded: "listing" refreshes the
   * city's feed, "rent_marked" tells the tenant the owner's answer. Never awaited.
   */
  event: (e: WorkerEvent) => void;
  /** Asks the Worker to do something and waits for its answer. */
  call: WorkerCall;
}

export type WorkerEvent =
  | { type: "listing"; id: string; city: string }
  | { type: "rent_marked" | "complaint" | "notice" | "visit"; id: string };

/** The Worker refused (its error code, e.g. "already_reminded"), or couldn't be reached ("offline"). */
export class WorkerError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
  ) {
    super(`Worker: ${code}`);
    this.name = "WorkerError";
  }
}
/** A Worker request whose answer matters (a reminder's result, a plan request). Throws WorkerError. */
export type WorkerCall = (type: string, payload?: Record<string, unknown>) => Promise<Record<string, unknown>>;

const NETWORK_CODES = new Set(["unavailable", "network-request-failed", "deadline-exceeded"]);

/** An unreachable backend shows an error instead of spinning forever. */
export async function network<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ManageError("network")), 20_000);
      }),
    ]);
  } catch (e) {
    const code = (e as { code?: string }).code?.replace(/^firestore\//, "");
    if (code && NETWORK_CODES.has(code)) throw new ManageError("network");
    if (code === "permission-denied") throw new ManageError("ownerToolsOff", "EasyStay refused this change. Your access to this property may have changed, or the plan it needs has ended.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export type ManageRepo = ReturnType<typeof createManageRepo>;

export function createManageRepo({ db, uid, now, event, call }: ManageRepoDeps) {
  const listingChanged = (l: { id: string; city: string }) => event({ type: "listing", ...l });
  const col = (name: keyof typeof COLLECTIONS) => collection(db, COLLECTIONS[name]);
  const ref = (name: keyof typeof COLLECTIONS, id: string) => doc(db, COLLECTIONS[name], id);
  const payment = (buildingId: string) => doc(db, COLLECTIONS.buildings, buildingId, "private", "payment");
  const house = (buildingId: string) => doc(db, COLLECTIONS.buildings, buildingId, "private", "house");
  const contact = (listingId: string) => doc(db, COLLECTIONS.properties, listingId, "private", "contact");
  const by = () => ({ updatedBy: uid() });
  const newId = () => doc(col("units")).id;

  function me(): string {
    const id = uid();
    if (!id) throw new ManageError("ownerToolsOff");
    return id;
  }

  /** The signed-in person as the rules see them: a verified owner with owner settings, or not. */
  async function editor(): Promise<Editor> {
    const id = me();
    const d = (await network(getDoc(ref("users", id)))).data() ?? {};
    const role = typeof d.role === "string" ? d.role.trim().toLowerCase() : "";
    const settings = ownerSettingsFromFirestore(d.ownerSettings);
    return { id, ownerToolsOn: settings !== null && (role === "owner" || role === "admin"), settings };
  }

  async function ownerId(): Promise<string> {
    const e = await editor();
    if (!e.ownerToolsOn) throw new ManageError("ownerToolsOff");
    return e.id;
  }

  // ───────────── Reading ─────────────

  /** Everything in one collection that names `value` in `field`, kept current. */
  const live =
    <T,>(name: keyof typeof COLLECTIONS, field: "ownerId" | "buildingId", value: string, map: (id: string, d: Doc) => T | null, ...more: ReturnType<typeof where>[]): Live<T> =>
    (onData, onError) =>
      onSnapshot(query(col(name), where(field, "==", value), ...more), (s) => onData(s.docs.flatMap((x) => map(x.id, x.data()) ?? [])), onError);

  /** One list for a scope: what the owner owns, plus the same for each building they look after. */
  const scoped = <T,>(scope: Scope, name: keyof typeof COLLECTIONS, map: (id: string, d: Doc) => T | null, ...more: ReturnType<typeof where>[]): Live<T>[] => [
    ...(scope.owner ? [live(name, "ownerId", scope.owner, map, ...more)] : []),
    ...scope.cared.map((id) => live(name, "buildingId", id, map, ...more)),
  ];

  /**
   * The buildings, units, tenancies and listings the person manages, kept current: all that `owner`
   * owns (null: not an owner) and the rooms and tenants of the buildings in `cared`, which they
   * look after for someone else. Calls back once all four have loaded. The cared buildings
   * themselves come from observeCaretaking; `buildings` here holds the owner's own.
   */
  function observeManaged(owner: string | null, cared: Pick<Building, "id" | "ownerId">[], onData: (d: OwnerData) => void, onError: (e: Error) => void): Unsubscribe {
    const state: Partial<OwnerData> = {};
    const scope: Scope = { owner, cared: cared.map((b) => b.id) };
    const caredIds = new Set(scope.cared);
    const emit = () => {
      const { buildings, units, tenancies, listings } = state;
      if (!buildings || !units || !tenancies || !listings) return;
      // The other owners' listings are public; only those of rooms in the cared buildings belong here.
      const rooms = new Set(units.filter((u) => caredIds.has(u.buildingId)).map((u) => u.id));
      onData({ buildings, units, tenancies, listings: listings.filter((p) => p.ownerId === owner || (p.unitId !== null && rooms.has(p.unitId))) });
    };
    const keep = <K extends keyof OwnerData>(key: K, parts: Live<OwnerData[K][number]>[]) =>
      mergeLive(
        parts,
        (all) => {
          state[key] = all as OwnerData[K];
          emit();
        },
        onError,
      );
    const listing = (id: string, d: Doc) => listingFromFirestore(id, d, now());
    const owners = [...new Set([...(owner ? [owner] : []), ...cared.map((b) => b.ownerId)])];
    const stops = [
      keep("buildings", owner ? [live("buildings", "ownerId", owner, buildingFromFirestore)] : []),
      keep("units", scoped(scope, "units", unitFromFirestore)),
      keep("tenancies", scoped(scope, "tenancies", tenancyFromFirestore)),
      keep("listings", owners.map((o) => live("properties", "ownerId", o, listing))),
    ];
    return () => stops.forEach((stop) => stop());
  }

  const observeOwner = (owner: string, onData: (d: OwnerData) => void, onError: (e: Error) => void) => observeManaged(owner, [], onData, onError);

  /**
   * The buildings `uid` looks after for other owners, kept current. A caretaker works while the
   * owner's free trial or Pro plan lasts (teamUntil, which the rules check too); when that
   * time passes the building moves to `paused` without waiting for another change.
   */
  function observeCaretaking(uid: string, onData: (c: Caretaking) => void, onError: (e: Error) => void): Unsubscribe {
    let all: Building[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const emit = () => {
      clearTimeout(timer);
      const at = now();
      const working = all.filter((b) => b.teamUntil > at);
      onData({ working, paused: all.filter((b) => b.teamUntil <= at) });
      const next = Math.min(...working.map((b) => b.teamUntil));
      // setTimeout holds about 24 days at most; a later end is picked up by the next change.
      if (Number.isFinite(next) && next - at < 2_000_000_000) timer = setTimeout(emit, next - at + 1000);
    };
    const stop = onSnapshot(
      query(col("buildings"), where(new FieldPath("members", uid), "==", "caretaker")),
      (s) => {
        all = s.docs.flatMap((x) => buildingFromFirestore(x.id, x.data()) ?? []).filter((b) => b.ownerId !== uid).sort((a, b) => a.createdAt - b.createdAt);
        emit();
      },
      onError,
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }

  /**
   * Whether `uid` lives in a place as a tenant now: a tenancy linked to them with no move-out
   * recorded (users.activeTenancyId stays after a move-out, so it isn't asked). Kept current; false
   * when the tenancies can't be read. Someone living as a tenant can't be a caretaker.
   */
  function observeLivingAsTenant(uid: string, onData: (living: boolean) => void): Unsubscribe {
    return onSnapshot(
      query(col("tenancies"), where("linkedUid", "==", uid)),
      (s) => onData(s.docs.some((x) => tenancyFromFirestore(x.id, x.data()).leftAt === null)),
      () => onData(false),
    );
  }

  /** Places owners invited the signed-in person to look after, by the email they sign in with. */
  async function caretakerInvites(): Promise<CaretakerInvites> {
    me();
    try {
      return caretakerInvitesFrom(await call("caretaker_invites"));
    } catch (e) {
      // No verified email on this sign-in: nobody could have invited it.
      if (e instanceof WorkerError && e.code === "no_email") return { invites: [], blockedAsTenant: false };
      throw new ManageError("network");
    }
  }

  /** Accepts an invite: the Worker lists the person as the building's caretaker. */
  async function acceptCaretaker(buildingId: string): Promise<void> {
    me();
    try {
      await call("caretaker_accept", { id: buildingId });
    } catch (e) {
      const code = e instanceof WorkerError ? e.code : "";
      if (code === "no_invite" || code === "no_email") throw new ManageError("notFound", "This invite is no longer open. Ask the owner to invite the email you sign in with.");
      if (code === "tenant_here") throw new ManageError("invalid", "You live here as a tenant, so you can’t also be this place’s caretaker. Ask the owner if this is a mistake.");
      if (code === "is_tenant") throw new ManageError("invalid", TENANT_CANT_CARETAKE);
      if (code === "own_building") throw new ManageError("invalid", "This is your own property.");
      if (code === "busy") throw new ManageError("invalid", "Couldn’t accept just now. Please try again.");
      throw new ManageError("network");
    }
  }

  /** The same four collections read once from the server (not the local cache). */
  async function loadOwner(owner: string): Promise<OwnerData> {
    const mine = (name: keyof typeof COLLECTIONS) => network(getDocs(query(col(name), where("ownerId", "==", owner))));
    const [b, u, t, p] = await Promise.all([mine("buildings"), mine("units"), mine("tenancies"), mine("properties")]);
    return {
      buildings: b.docs.flatMap((x) => buildingFromFirestore(x.id, x.data()) ?? []),
      units: u.docs.flatMap((x) => unitFromFirestore(x.id, x.data()) ?? []),
      tenancies: t.docs.map((x) => tenancyFromFirestore(x.id, x.data())),
      listings: p.docs.flatMap((x) => listingFromFirestore(x.id, x.data(), now()) ?? []),
    };
  }

  async function ownerUnits(owner: string, buildingId?: string): Promise<Unit[]> {
    const filters = [where("ownerId", "==", owner), ...(buildingId ? [where("buildingId", "==", buildingId)] : [])];
    const s = await network(getDocs(query(col("units"), ...filters)));
    return s.docs.flatMap((x) => unitFromFirestore(x.id, x.data()) ?? []);
  }

  async function ownerListings(owner: string): Promise<Map<string, Listing>> {
    const s = await network(getDocs(query(col("properties"), where("ownerId", "==", owner))));
    return new Map(s.docs.flatMap((x) => (listingFromFirestore(x.id, x.data(), now()) ? [[x.id, listingFromFirestore(x.id, x.data(), now())!]] : [])));
  }

  // ───────────── Listings that follow a unit ─────────────

  /** Details only: never overwrites counters or lifecycle fields. */
  async function updateListingDetails(p: Listing): Promise<void> {
    const kept = new Set(["totalViews", "periodViews", "status", "publishedAt", "expiresAt", "ownerId", "unitId", "availableBeds"]);
    const data = Object.fromEntries(Object.entries(listingToFirestore(p)).filter(([k]) => !kept.has(k)));
    await network(updateDoc(ref("properties", p.id), data));
    listingChanged({ id: p.id, city: p.location.city });
  }

  async function setListingStatus(p: Listing, status: Listing["status"]): Promise<void> {
    await network(updateDoc(ref("properties", p.id), { status }));
    listingChanged({ id: p.id, city: p.location.city });
  }

  async function deleteListing(p: Listing): Promise<void> {
    const batch = writeBatch(db);
    batch.delete(contact(p.id));
    batch.delete(ref("properties", p.id));
    await network(batch.commit());
    listingChanged({ id: p.id, city: p.location.city });
  }

  // ───────────── Buildings ─────────────

  /**
   * Creates (`existing` null) or updates a building and returns its id. Listings of its units
   * pick up the new details. `floors` and `showWhenFull` undefined keep what is saved.
   */
  async function saveBuilding(
    d: BuildingInput,
    kind: BuildingKind,
    existing: Building | null,
    extra: { floors?: Building["floors"]; showWhenFull?: boolean } = {},
  ): Promise<string> {
    const owner = await ownerId();
    if (Object.keys(buildingInputErrors(d)).length > 0) throw new ManageError("invalid");
    const units = existing ? await ownerUnits(owner, existing.id) : [];
    const listings = existing ? await ownerListings(owner) : new Map<string, Listing>();
    // Live listings keep the photos they need.
    if (d.photoUrls.length < 3 && units.some((u) => u.listingId && listings.get(u.listingId)?.status === "ACTIVE")) {
      throw new ManageError("photosNeeded", "Rooms of this property are online, so it needs at least 3 photos.");
    }
    const building: Building = {
      id: existing?.id ?? newId(),
      ownerId: owner,
      name: d.name.trim(),
      kind: existing?.kind ?? kind,
      location: { ...d.location, houseNumber: d.location.houseNumber.trim(), landmark: d.location.landmark.trim() },
      gender: d.gender,
      photoUrls: d.photoUrls,
      furnishing: d.furnishing,
      food: d.food,
      amenities: d.amenities,
      electricity: d.electricity,
      description: d.description.trim(),
      floors: cleanFloors(extra.floors ?? existing?.floors ?? []),
      createdAt: existing?.createdAt ?? now(),
      showWhenFull: extra.showWhenFull ?? existing?.showWhenFull ?? false,
      foodMenu: existing?.foodMenu ?? {},
      foodPhotos: existing?.foodPhotos ?? {},
      caretakers: existing?.caretakers ?? {},
      caretakerEmails: existing?.caretakerEmails ?? [],
      ownerContact: existing?.ownerContact ?? null,
      ownerName: existing?.ownerName ?? "",
      teamUntil: existing?.teamUntil ?? 0,
      electricityRate: existing?.electricityRate ?? 0,
    };
    // Merge: tenantUids belongs to the Worker and must survive an edit.
    await network(setDoc(ref("buildings", building.id), buildingToFirestore(building), { merge: true }));
    for (const u of units) {
      const p = u.listingId ? listings.get(u.listingId) : undefined;
      if (!p) continue;
      await updateListingDetails(describeListing(p, u, building));
      // "Keep showing when full" switched off: full rooms go offline.
      if (!building.showWhenFull && p.status === "ACTIVE" && toLetCount(u) === 0) {
        await setListingStatus(p, isFull(u) ? "RENTED" : "PAUSED");
      }
    }
    return building.id;
  }

  /** Former tenants are kept, so collected rent stays correct. */
  async function deleteUnits(which: (u: Unit) => boolean): Promise<void> {
    const owner = await ownerId();
    const units = (await ownerUnits(owner)).filter(which);
    if (units.some((u) => !isEmpty(u))) throw new ManageError("spaceOccupied");
    const listings = await ownerListings(owner);
    for (const u of units) {
      const p = u.listingId ? listings.get(u.listingId) : undefined;
      if (p) await deleteListing(p);
      await network(deleteDoc(ref("units", u.id)));
    }
  }

  /**
   * Its private documents (UPI ID, house info) go first: subcollections outlive their document.
   * Only the ones that exist: the rules refuse deleting a document that isn't there (the app
   * deletes both blindly, so it can't delete a building that never had a UPI ID or house info).
   */
  async function deleteBuilding(id: string): Promise<void> {
    await deleteUnits((u) => u.buildingId === id);
    for (const priv of [payment(id), house(id)]) {
      if ((await network(getDoc(priv))).exists()) await network(deleteDoc(priv));
    }
    await network(deleteDoc(ref("buildings", id)));
  }

  // ───────────── Units ─────────────

  async function checkNumbers(owner: string, buildingId: string, numbers: string[], except?: string): Promise<void> {
    const norm = (s: string) => s.trim().toLowerCase();
    const taken = new Set((await ownerUnits(owner, buildingId)).filter((u) => u.id !== except).map((u) => norm(u.number)));
    if (new Set(numbers.map(norm)).size !== numbers.length || numbers.some((n) => taken.has(norm(n)))) throw new ManageError("duplicateUnit");
  }

  async function addUnits(
    building: Building,
    input: { floor: number; numbers: string[]; type: PropertyTypeCode; size: string; rent: number; deposit: number | null },
  ): Promise<void> {
    me();
    if (input.numbers.length === 0 || input.numbers.some((n) => n.trim() === "") || input.rent <= 0) throw new ManageError("invalid");
    await checkNumbers(building.ownerId, building.id, input.numbers);
    const batch = writeBatch(db);
    for (const n of input.numbers) {
      const unit: Unit = {
        id: newId(),
        ownerId: building.ownerId,
        buildingId: building.id,
        floor: input.floor,
        number: n.trim(),
        type: input.type,
        size: input.size,
        rent: input.rent,
        deposit: input.deposit,
        beds: Object.fromEntries(bedKeys(input.type, input.size).map((k): [string, Bed] => [k, bed()])),
        listingId: null,
      };
      batch.set(ref("units", unit.id), unitToFirestore(unit));
    }
    await network(batch.commit());
  }

  /**
   * One atomic edit of a unit: the unit, its listing (with the owner's numbers), and the tenancy
   * that starts or ends with it are written together, and the rules check the result as a whole.
   */
  async function editUnit(unitId: string, change: UnitChange, opts: EditOptions = {}): Promise<void> {
    const who = await editor();
    const newListingId = doc(col("properties")).id;
    const written = await network(
      runTransaction(db, async (tx) => {
        const unitSnap = await tx.get(ref("units", unitId));
        const unit = unitSnap.exists() ? unitFromFirestore(unitId, unitSnap.data()) : null;
        const buildingSnap = unit ? await tx.get(ref("buildings", unit.buildingId)) : null;
        const building = unit && buildingSnap?.exists() ? buildingFromFirestore(unit.buildingId, buildingSnap.data()) : null;
        if (!unit || !building) throw new ManageError("notFound");
        const listingSnap = unit.listingId ? await tx.get(ref("properties", unit.listingId)) : null;
        const listing = unit.listingId && listingSnap?.exists() ? listingFromFirestore(unit.listingId, listingSnap.data(), now()) : null;

        const e = planUnitEdit({ unit, building, listing }, change, who, now(), newListingId, opts);
        tx.set(ref("units", unitId), unitToFirestore(e.unit));
        if (e.started) tx.set(ref("tenancies", e.started.id), { ...tenancyToFirestore(e.started), ...by() });
        if (e.endedId) tx.update(ref("tenancies", e.endedId), { leftAt: e.endedAt, endReason: e.endReason, ...by() });
        if (e.notice) tx.update(ref("tenancies", e.notice[0]), { notice: noticeToFirestore(e.notice[1]), ...by() });
        if (e.listing) {
          const data = listingToFirestore(e.listing);
          if (e.newListing) {
            tx.set(ref("properties", e.listing.id), data);
          } else {
            // View counters are never written back from here; a new period restarts its own.
            delete data.ownerId;
            delete data.totalViews;
            if (!e.renewed) delete data.periodViews;
            tx.update(ref("properties", e.listing.id), data);
          }
          if (e.contact) tx.set(contact(e.listing.id), contactToFirestore(e.contact, e.listing.ownerId));
        }
        return e.listing;
      }),
    );
    if (written) listingChanged({ id: written.id, city: written.location.city });
  }

  const run = (unitId: string, e: { change: UnitChange; opts: EditOptions }) => editUnit(unitId, e.change, e.opts);

  async function saveUnit(unit: Unit, input: Parameters<typeof updateUnit>[0]): Promise<void> {
    const e = updateUnit(input);
    await checkNumbers(unit.ownerId, unit.buildingId, [input.number], unit.id);
    await run(unit.id, e);
  }

  // ───────────── Tenants ─────────────

  /**
   * Adds a tenant to a vacant space, unless the property already holds the most it can
   * (MAX_TENANTS_PER_BUILDING current tenants). Counted just before the write: two people adding
   * the hundredth at the same moment could both get through, which the limit can live with.
   */
  async function addTenantTo(unitId: string, bedKey: string, input: TenantInput): Promise<void> {
    me();
    const snap = await network(getDoc(ref("units", unitId)));
    const unit = snap.exists() ? unitFromFirestore(unitId, snap.data()) : null;
    if (!unit) throw new ManageError("notFound");
    const units = await ownerUnits(unit.ownerId, unit.buildingId);
    if (tenantsInBuilding(units, unit.buildingId) >= MAX_TENANTS_PER_BUILDING) throw new ManageError("invalid", TENANT_LIMIT_MESSAGE);
    await run(unitId, addTenant(unitId, bedKey, input, newId(), now()));
  }

  /** Payments are written separately, so editing details can't undo one made on another device. */
  async function updateTenant(t: Tenancy, input: TenantInput): Promise<void> {
    if (!tenantInputValid(input)) throw new ManageError("invalid");
    const next: Tenancy = { ...t, name: input.name.trim(), phone: appPhone(input.phone), rent: input.rent, deposit: input.deposit, joinedAt: input.joinedAt, dueDay: input.dueDay ?? t.dueDay };
    const data: Doc = { ...tenancyToFirestore(next), ...by() };
    delete data.payments;
    delete data.leftAt;
    delete data.ownerId;
    await network(updateDoc(ref("tenancies", t.id), data));
  }

  /**
   * A rent payment the tenant reported by UPI ("I've paid" + UTR) that waits for an answer:
   * rentMonths/{tenancyId}_{yyyymm} with status SENT. Null when there is none.
   */
  async function reportedRent(t: Tenancy, month: string): Promise<{ id: string; amount: number } | null> {
    const s = await network(
      // The building is named so that a caretaker may ask too (the rules need it to tell whose it is).
      getDocs(query(col("rentMonths"), where("ownerId", "==", t.ownerId), where("buildingId", "==", t.buildingId), where("tenancyId", "==", t.id), where("status", "==", "SENT"))),
    );
    const hit = s.docs.find((x) => x.data().month === month);
    return hit ? { id: hit.id, amount: typeof hit.data().amount === "number" ? hit.data().amount : dueFor(t, month) } : null;
  }

  /**
   * Marks a month paid (the amount due) or undoes it. Either way a line is added to the rent
   * history. Marking paid a month the tenant reported by UPI answers that report too.
   */
  async function setPaid(t: Tenancy, month: string, paid: boolean): Promise<void> {
    const who = me();
    const at = now();
    const reported = paid ? await reportedRent(t, month) : null;
    if (reported) {
      const batch = writeBatch(db);
      batch.update(ref("rentMonths", reported.id), { status: "PAID", markedAt: at, markedBy: who });
      batch.update(ref("tenancies", t.id), {
        [`payments.${month}`]: reported.amount,
        [`paidOn.${month}`]: at,
        [`paidBy.${month}`]: who,
        rentLog: arrayUnion(rentChangeToFirestore({ month, paid: true, amount: reported.amount, by: who, at })),
        // An earlier "Not received" reason no longer applies.
        [`payNotes.${month}`]: deleteField(),
        updatedBy: who,
      });
      await network(batch.commit());
      event({ type: "rent_marked", id: reported.id });
      return;
    }
    const amount = paid ? dueFor(t, month) : null;
    await network(
      updateDoc(ref("tenancies", t.id), {
        [`payments.${month}`]: amount ?? deleteField(),
        [`paidOn.${month}`]: amount === null ? deleteField() : at,
        [`paidBy.${month}`]: amount === null ? deleteField() : who,
        // Kept for good: Undo no longer erases that the month was marked paid.
        rentLog: arrayUnion(rentChangeToFirestore({ month, paid, amount, by: who, at })),
        // Marked paid another way (cash): an earlier "Not received" reason no longer applies.
        ...(paid ? { [`payNotes.${month}`]: deleteField() } : {}),
        ...by(),
      }),
    );
  }

  // ───────────── Move-out notice ─────────────

  const setNotice = (tenancyId: string, notice: MoveOutNotice | null) =>
    network(updateDoc(ref("tenancies", tenancyId), { notice: noticeToFirestore(notice), ...by() }));

  /** Writes the notice; through the unit (and its listing) only when the space is listed ahead. */
  async function editNotice(t: Tenancy, notice: MoveOutNotice | null, next: (b: Bed) => Bed): Promise<void> {
    if (t.leftAt !== null) throw new ManageError("spaceVacant");
    const unitSnap = await network(getDoc(ref("units", t.unitId)));
    const unit = unitSnap.exists() ? unitFromFirestore(t.unitId, unitSnap.data()) : null;
    if (!unit?.beds[t.bed]?.toLet) return setNotice(t.id, notice);
    await run(t.unitId, noticeThroughUnit(t, notice, next));
  }


  // ───────────── The owner's account and plan ─────────────

  /** users/{uid}, kept current: what the plan unlocks, and the numbers that go on listings. */
  function observeAccount(owner: string, onData: (a: Account) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      ref("users", owner),
      (s) => {
        const d = s.data() ?? {};
        onData({ entitlement: entitlementFromUser(d, now()), settings: ownerSettingsFromFirestore(d.ownerSettings) });
      },
      onError,
    );
  }

  async function teamOn(): Promise<boolean> {
    return entitlementFromUser((await network(getDoc(ref("users", me())))).data() ?? {}, now()).teamOn;
  }

  /** The owner's open plan request, if any (planRequests/{uid}: written by the Worker). */
  function observePlanRequest(owner: string, onData: (r: PlanRequest | null) => void): Unsubscribe {
    return onSnapshot(
      ref("planRequests", owner),
      (s) => {
        const d = s.data();
        const tier = d?.tier === "PREMIUM" || d?.tier === "MULTI" ? (d.tier as PlanTier) : null;
        onData(tier ? { tier, createdAt: typeof d?.createdAt === "number" ? d.createdAt : 0 } : null);
      },
      () => onData(null),
    );
  }

  /** Asks EasyStay for a plan; they call, take the payment and activate it. Asking again replaces the request. */
  async function requestPlan(tier: Exclude<PlanTier, "FREE">): Promise<void> {
    me();
    try {
      await call("plan_request", { tier });
    } catch (e) {
      throw new ManageError(e instanceof WorkerError && e.code === "not_owner" ? "ownerToolsOff" : "network");
    }
  }

  // ───────────── Around the building ─────────────

  /** Wi-Fi, gate time, house rules and numbers (buildings/{id}/private/house). */
  async function houseInfo(buildingId: string): Promise<HouseInfo> {
    return houseInfoFromFirestore((await network(getDoc(house(buildingId)))).data());
  }

  async function saveHouseInfo(b: Building, info: HouseInfo): Promise<void> {
    me();
    const clean = cleanHouseInfo(info);
    if (!houseInfoValid(clean)) throw new ManageError("invalid", `Check the house info: each number needs a name and at least 10 digits, and up to ${MAX_HOUSE_WIFIS} Wi-Fi networks.`);
    await network(setDoc(house(b.id), houseInfoToFirestore(clean, b.ownerId)));
  }

  /** The owner's UPI ID for a building; null when none. */
  async function upiId(buildingId: string): Promise<string | null> {
    const v = (await network(getDoc(payment(buildingId)))).data()?.upiId;
    return typeof v === "string" && v !== "" ? v : null;
  }

  /** Empty removes it (tenants then don't see "Pay rent"). */
  async function saveUpiId(buildingId: string, value: string): Promise<void> {
    const owner = await ownerId();
    const v = value.trim();
    if (v !== "" && !UPI_ID_PATTERN.test(v)) throw new ManageError("invalid", "A UPI ID looks like name@bank.");
    if (v !== "") return network(setDoc(payment(buildingId), { ownerId: owner, upiId: v }));
    if ((await network(getDoc(payment(buildingId)))).exists()) await network(deleteDoc(payment(buildingId)));
  }

  /** The building's weekly menu; the listings of its rooms show it too. */
  async function saveFoodMenu(b: Building, menu: FoodMenuDoc): Promise<void> {
    me();
    await network(updateDoc(ref("buildings", b.id), { foodMenu: foodMenuToFirestore(menu) }));
    const updated: Building = { ...b, foodMenu: menu };
    const listings = await ownerListings(b.ownerId);
    for (const u of await ownerUnits(b.ownerId, b.id)) {
      const p = u.listingId ? listings.get(u.listingId) : undefined;
      if (p) await updateListingDetails(describeListing(p, u, updated));
    }
  }

  /**
   * Photos of what was served (buildings.foodPhotos, the last week by day and meal), which tenants
   * living there see beside the menu. Under the shared rules only the owner can write the field.
   */
  async function saveFoodPhotos(b: Building, photos: FoodPhotos): Promise<void> {
    me();
    await network(updateDoc(ref("buildings", b.id), { foodPhotos: foodPhotosToFirestore(photos) }));
  }

  /** Invites `email` to manage `b`. They sign in to the app with that email and accept there. */
  async function inviteCaretaker(b: Building, email: string, myEmail: string | null): Promise<void> {
    const who = await editor();
    const e = email.trim().toLowerCase();
    if (!who.ownerToolsOn || !who.settings || b.ownerId !== who.id) throw new ManageError("ownerToolsOff");
    if (!EMAIL_PATTERN.test(e) || e === myEmail?.toLowerCase()) throw new ManageError("invalid", "Enter the caretaker’s email address (not your own).");
    if (b.caretakerEmails.includes(e)) return;
    if (b.caretakerEmails.length >= MAX_CARETAKER_INVITES) throw new ManageError("invalid", `Up to ${MAX_CARETAKER_INVITES} invites can wait at a time.`);
    // Caretakers come with Pro (or the free trial).
    if (!(await teamOn())) throw new ManageError("planRequired", "Caretakers come with the Pro plan.");
    await network(updateDoc(ref("buildings", b.id), { memberEmails: [...b.caretakerEmails, e] }));
    // So the caretaker can put rooms online with the owner's numbers.
    const c = who.settings.contact;
    await network(updateDoc(ref("buildings", b.id), { ownerContact: { phone: c.phone, whatsapp: c.whatsapp, method: c.method } }));
  }

  async function cancelCaretakerInvite(b: Building, email: string): Promise<void> {
    await ownerId();
    await network(updateDoc(ref("buildings", b.id), { memberEmails: b.caretakerEmails.filter((x) => x !== email) }));
  }

  /** Their access ends at once. */
  async function removeCaretaker(b: Building, caretakerUid: string): Promise<void> {
    await ownerId();
    await network(updateDoc(ref("buildings", b.id), { [`members.${caretakerUid}`]: deleteField() }));
  }

  // ───────────── Invite codes ─────────────

  const observeInvites = (scope: Scope, onData: (all: Invite[]) => void, onError: (e: Error) => void) => mergeLive(scoped(scope, "invites", inviteFromFirestore), onData, onError);

  /**
   * A code for `t` to enter under My Stay in the app: `open` when there is one, otherwise a new
   * one that works once, for 24 hours (INVITE_HOURS).
   */
  async function inviteTenant(t: Tenancy, open?: Invite): Promise<Invite> {
    me();
    if (t.leftAt !== null || t.linkedUid !== null) throw new ManageError("invalid", "This tenant is already on the app, or has moved out.");
    if (open) return open;
    const at = now();
    let last: unknown;
    // A taken code (one in a million) is refused; try another.
    for (let attempt = 0; attempt < 4; attempt++) {
      const invite: Invite = { code: newInviteCode(), ownerId: t.ownerId, tenancyId: t.id, buildingId: t.buildingId, createdAt: at, expiresAt: at + INVITE_MS, usedBy: null };
      try {
        await network(setDoc(ref("invites", invite.code), inviteToFirestore(invite)));
        return invite;
      } catch (e) {
        if (e instanceof ManageError && e.kind === "network") throw e;
        last = e;
      }
    }
    throw last;
  }

  const deleteInvite = (code: string) => network(deleteDoc(ref("invites", code)));

  // ───────────── Reminders ─────────────

  /** Stops reminders until `until` (the promised day, from tomorrow up to 60 days after). */
  async function pauseReminders(t: Tenancy, reason: string, until: Date): Promise<void> {
    const day = pauseDay(until, now());
    if (day === null) throw new ManageError("invalid", "Choose a day from tomorrow up to 60 days ahead.");
    await network(updateDoc(ref("tenancies", t.id), { reminderPause: { reason: reason.trim(), until: day }, ...by() }));
  }

  const resumeReminders = (t: Tenancy) => network(updateDoc(ref("tenancies", t.id), { reminderPause: null, ...by() }));

  /**
   * An in-app rent reminder to one linked tenant (`tenancyId`) or to everyone with rent pending
   * (null), once per tenant per day.
   */
  async function remind(tenancyId: string | null): Promise<RemindResult> {
    me();
    try {
      const r = tenancyId === null ? await call("remind_all") : await call("remind", { id: tenancyId });
      const n = (k: string) => (typeof r[k] === "number" ? Math.trunc(r[k] as number) : 0);
      return { sent: n("sent"), notLinked: n("notLinked"), already: n("already") };
    } catch (e) {
      const code = e instanceof WorkerError ? e.code : "";
      if (code === "already_reminded") throw new ManageError("invalid", "Already reminded today.");
      if (code === "nothing_due") throw new ManageError("invalid", "Nothing is due from this tenant.");
      if (code === "not_linked") throw new ManageError("invalid", "This tenant isn’t on the EasyStay app yet. Remind them on WhatsApp or by phone.");
      throw new ManageError("network");
    }
  }

  // ───────────── Deposit ─────────────

  /** Deposit received, deductions and what was returned; deductions plus the return can't exceed the deposit. */
  async function setDeposit(t: Tenancy, record: DepositRecord): Promise<void> {
    me();
    if (!depositRecordValid(t, record)) throw new ManageError("invalid", "Deductions and the amount returned can’t be more than the deposit, and every deduction needs a reason.");
    await network(updateDoc(ref("tenancies", t.id), { depositRecord: depositRecordToFirestore(record), ...by() }));
  }

  // ───────────── Rent reported by UPI ─────────────

  /** Payments tenants reported ("I've paid" + UTR) that the owner hasn't answered, oldest first. */
  const observeRentToConfirm = (scope: Scope, onData: (all: RentMonth[]) => void, onError: (e: Error) => void) =>
    mergeLive(scoped(scope, "rentMonths", rentMonthFromFirestore, where("status", "==", "SENT")), (all) => onData(all.sort((a, b) => a.sentAt - b.sentAt)), onError);

  /**
   * Paid: the money is in the owner's account (also recorded in the tenancy's payments).
   * Not received: the tenant is told and can report again. `note` says why (optional, up to 200
   * characters): it is kept on the tenancy (payNotes.<month>), where the tenant reads it in My
   * Stay; an answer without one clears the note of an earlier try. The shared rules allow only
   * status, markedAt and markedBy on rentMonths itself.
   */
  async function answerRent(rent: RentMonth, received: boolean, note = ""): Promise<void> {
    const who = me();
    const at = now();
    const why = note.trim();
    if (why.length > MAX_PAY_NOTE) throw new ManageError("invalid", `Keep the reason to ${MAX_PAY_NOTE} characters.`);
    const batch = writeBatch(db);
    batch.update(ref("rentMonths", rent.id), { status: received ? "PAID" : "NOT_RECEIVED", markedAt: at, markedBy: who });
    if (received) {
      batch.update(ref("tenancies", rent.tenancyId), {
        [`payments.${rent.month}`]: rent.amount,
        [`paidOn.${rent.month}`]: at,
        [`paidBy.${rent.month}`]: who,
        rentLog: arrayUnion(rentChangeToFirestore({ month: rent.month, paid: true, amount: rent.amount, by: who, at })),
        [`payNotes.${rent.month}`]: deleteField(),
        updatedBy: who,
      });
    } else {
      batch.update(ref("tenancies", rent.tenancyId), {
        [`payNotes.${rent.month}`]: why === "" ? deleteField() : { text: why, by: who, at },
        updatedBy: who,
      });
    }
    await network(batch.commit());
    event({ type: "rent_marked", id: rent.id });
  }

  return {
    newId,
    editor,
    observeAccount,
    observePlanRequest,
    requestPlan,
    withdrawPlanRequest: () => network(deleteDoc(ref("planRequests", me()))),
    houseInfo,
    saveHouseInfo,
    upiId,
    saveUpiId,
    saveFoodMenu,
    saveFoodPhotos,
    inviteCaretaker,
    cancelCaretakerInvite,
    removeCaretaker,
    observeInvites,
    inviteTenant,
    deleteInvite,
    pauseReminders,
    resumeReminders,
    remind,
    setDeposit,
    observeRentToConfirm,
    answerRent,
    observeOwner,
    observeManaged,
    observeCaretaking,
    observeLivingAsTenant,
    caretakerInvites,
    acceptCaretaker,
    loadOwner,
    saveBuilding,
    deleteBuilding,
    addUnits,
    saveUnit,
    deleteUnit: (id: string) => deleteUnits((u) => u.id === id),
    editUnit,
    /** Publishes a vacant space (`bedKey` omitted = every vacant one) for 15 days. */
    makeToLet: (unitId: string, bedKey?: string) => run(unitId, makeToLet(bedKey)),
    stopToLet: (unitId: string, bedKey?: string) => run(unitId, stopToLet(bedKey)),
    relist: (unitId: string) => run(unitId, relist()),
    addTenant: addTenantTo,
    updateTenant,
    vacate: (t: Tenancy, opts: { toLet: boolean; reason?: EndReason | null }) => run(t.unitId, vacate(t, opts.toLet, opts.reason)),
    freeMissingSpace: (unitId: string, bedKey: string, tenancyId: string) => run(unitId, freeMissingSpace(bedKey, tenancyId)),
    setPaid,
    /** The owner records (or changes) the day `t` moves out; it counts as confirmed. */
    recordNotice: (t: Tenancy, day: Date) => {
      const notice = recordedNotice(t, day, now());
      return editNotice(t, notice, (b) => (b.toLet ? bed({ tenancyId: t.id, toLet: true, from: notice.date }) : b));
    },
    /** The owner agrees to the date the tenant gave. */
    confirmNotice: (t: Tenancy) => {
      if (!t.notice || t.leftAt !== null) throw new ManageError("notFound");
      return setNotice(t.id, { ...t.notice, confirmed: true });
    },
    /** The tenant is staying after all: the notice goes, and so does a listing made for their space. */
    cancelNotice: (t: Tenancy) => editNotice(t, null, () => bed({ tenancyId: t.id })),
    listFromMoveOut: (t: Tenancy) => run(t.unitId, listFromMoveOut(t)),
  };
}
