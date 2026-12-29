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
  type WriteBatch,
  arrayRemove,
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
  TENANT_STILL_THERE,
  tenantStillThere,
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
  str,
  tenancyFromFirestore,
  tenancyOrNull,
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
  electricityNotCollected,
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
 * Several live lists as one: calls back once every part has answered, then on each change.
 *
 * A part that fails is always reported (`onError`), and what it last said stays in the list: real
 * data is never swapped for an empty list, and a failure by itself announces nothing. Only a part
 * that fails before its first answer (a place whose owner's plan just lapsed) has nothing to
 * show: the others still do, after the error. When no part has anything, there is only the error.
 * Firestore ends a listener that failed, so a failed part stays as it is until the caller
 * subscribes again.
 */
export function mergeLive<T>(parts: Live<T>[], onData: (all: T[]) => void, onError: (e: Error) => void): Unsubscribe {
  if (parts.length === 0) {
    onData([]);
    return () => {};
  }
  const got: (T[] | undefined)[] = parts.map(() => undefined);
  /** Parts that ended before ever answering. */
  const lost = parts.map(() => false);
  const emit = () => {
    if (got.every((g, i) => g !== undefined || lost[i]) && got.some((g) => g !== undefined)) onData(got.flatMap((g) => g ?? []));
  };
  const stops = parts.map((part, i) =>
    part(
      (all) => {
        got[i] = all;
        lost[i] = false;
        emit();
      },
      (e) => {
        onError(e);
        if (got[i] !== undefined || lost[i]) return;
        // The first load: nothing was announced yet, and the other parts shouldn't wait for ever.
        lost[i] = true;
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
const codeOf = (e: unknown) => {
  const code = typeof e === "object" && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === "string" ? code.replace(/^firestore\//, "") : undefined;
};

const ACCESS_DENIED = "EasyStay refused this change. Your access to this property may have changed, or the plan it needs has ended.";
/**
 * Why the rules refuse a rent mark or a new meter reading from someone who does manage the place:
 * the line carries this device's time and must be within 10 minutes of the server's
 * (firestore.rules rentLineOk, meterReadings.createdAt), and a rent report is answered once.
 */
export const RENT_DENIED = "EasyStay refused this. The month may already be marked on another device, or this device's clock is wrong. Check the time and reload.";
/**
 * A rent mark or meter reading that is still waiting to be sent: it carries the time it was made,
 * and the rules refuse it once that is more than 10 minutes old.
 */
export const RENT_PENDING = "Not sent yet: this device seems to be offline. Keep this page open. It goes through if you're back online within 10 minutes. After that, reload and check whether it was saved.";

/** How long a request may take before the person is told something. */
const NETWORK_WAIT_MS = 20_000;
/** Writes sent together (Firestore's own limit for a batch is 500). */
const BATCH_SIZE = 400;
/** Rooms deleted in one transaction: each is read again inside it. */
const DELETE_CHUNK = 100;

export interface NetworkOptions {
  /**
   * A write (set, update, delete, a batch). Firestore keeps a write queued in this tab and sends it
   * when the connection is back, so running out of time is "pending", never a failure to retry.
   * Not for transactions: those need the server and are not queued.
   */
  write?: boolean;
  /** What a refusal by the rules means for this request (default: access or the plan changed). */
  denied?: string;
  /** What to say when a write is still queued (default: PENDING_MESSAGE). */
  pending?: string;
}

/** Firestore's error as something to tell the person. */
function explain(e: unknown, denied = ACCESS_DENIED): unknown {
  const code = codeOf(e);
  if (code && NETWORK_CODES.has(code)) return new ManageError("network");
  if (code === "permission-denied") return new ManageError("ownerToolsOff", denied);
  return e;
}

type LateFailure = (e: Error) => void;
const lateFailures = new Set<LateFailure>();
/**
 * Hears about a write that was reported as pending and was refused once it was sent (Firestore
 * then takes it off the screen again). Returns the way to stop listening.
 */
export function onLateFailure(listener: LateFailure): () => void {
  lateFailures.add(listener);
  return () => void lateFailures.delete(listener);
}

/**
 * An unreachable backend shows an error instead of spinning forever. A read (or a transaction)
 * that gets no answer failed; a write that gets none is pending (see NetworkOptions.write).
 */
export async function network<T>(work: Promise<T>, opts: NetworkOptions = {}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          if (!opts.write) return reject(new ManageError("network"));
          // Still queued: if the server refuses it later, say so then.
          work.catch((e: unknown) => {
            const why = explain(e, opts.denied);
            const told = why instanceof Error ? why : new ManageError("network");
            lateFailures.forEach((listener) => listener(told));
          });
          reject(new ManageError("pending", opts.pending));
        }, NETWORK_WAIT_MS);
      }),
    ]);
  } catch (e) {
    throw explain(e, opts.denied);
  } finally {
    clearTimeout(timer);
  }
}

/** A write through `network`: pending when it gets no answer in time. */
export const sent = <T,>(work: Promise<T>, opts: Omit<NetworkOptions, "write"> = {}) => network(work, { ...opts, write: true });
/** For a rent mark, its undo or a meter reading: refused by the rules for its own reasons, and short-lived while queued. */
export const RENT_WRITE: Omit<NetworkOptions, "write"> = { denied: RENT_DENIED, pending: RENT_PENDING };

/** Why a live list stopped, in words for the screen: never Firebase's own text. */
export function loadErrorText(e: unknown): string {
  if (e instanceof ManageError) return e.message;
  const code = codeOf(e);
  if (code === "permission-denied" || code === "unauthenticated") return "EasyStay stopped showing some of this: your access may have changed, or you were signed out. Try again, or reload the page.";
  if (code && NETWORK_CODES.has(code)) return "Couldn't reach EasyStay. Check your connection and try again.";
  if (code === "resource-exhausted") return "EasyStay is busy right now. Wait a minute and try again.";
  return "Something went wrong while loading. Try again, or reload the page.";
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
      keep("tenancies", scoped(scope, "tenancies", tenancyOrNull)),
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
      (s) => onData(s.docs.some((x) => (x.data().leftAt ?? null) === null)),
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
      tenancies: t.docs.flatMap((x) => tenancyOrNull(x.id, x.data()) ?? []),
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

  /** A listing's details as an update: never its counters or lifecycle fields. */
  function listingDetails(p: Listing): Doc {
    const kept = new Set(["totalViews", "periodViews", "status", "publishedAt", "expiresAt", "ownerId", "unitId", "availableBeds"]);
    return Object.fromEntries(Object.entries(listingToFirestore(p)).filter(([k]) => !kept.has(k)));
  }

  /** One write of a larger change; `then` runs once it has reached the server (telling the Worker). */
  interface Write {
    apply: (batch: WriteBatch) => void;
    then?: () => void;
  }

  /** Sends the writes together, 400 to a batch (a batch takes 500): each batch lands whole or not at all. */
  async function commitAll(writes: Write[]): Promise<void> {
    for (let i = 0; i < writes.length; i += BATCH_SIZE) {
      const chunk = writes.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const w of chunk) w.apply(batch);
      await sent(batch.commit().then(() => chunk.forEach((w) => w.then?.())));
    }
  }

  // ───────────── Buildings ─────────────

  /**
   * Creates (`existing` null) or updates a building and returns its id. Listings of its units
   * pick up the new details. `floors` and `showWhenFull` undefined keep what is saved. `id` (from
   * `newId()`, kept by the form while it shows a new building) makes saving it again the same
   * building, not a second one.
   */
  async function saveBuilding(
    d: BuildingInput,
    kind: BuildingKind,
    existing: Building | null,
    extra: { floors?: Building["floors"]; showWhenFull?: boolean; id?: string } = {},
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
      id: existing?.id ?? extra.id ?? newId(),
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
    const writes: Write[] = [{ apply: (batch) => batch.set(ref("buildings", building.id), buildingToFirestore(building), { merge: true }) }];
    // The building and its rooms' listings change together, so a listing never shows old details.
    for (const u of units) {
      const p = u.listingId ? listings.get(u.listingId) : undefined;
      if (!p) continue;
      // "Keep showing when full" switched off: full rooms go offline.
      const offline = !building.showWhenFull && p.status === "ACTIVE" && toLetCount(u) === 0;
      const data: Doc = { ...listingDetails(describeListing(p, u, building)), ...(offline ? { status: isFull(u) ? "RENTED" : "PAUSED" } : {}) };
      writes.push({
        apply: (batch) => batch.update(ref("properties", p.id), data),
        // The Worker puts one listing into its city's feed per event, so each is told.
        then: () => listingChanged({ id: p.id, city: building.location.city }),
      });
    }
    await commitAll(writes);
    return building.id;
  }

  /**
   * Deletes empty rooms with their listings, and with the last of them `buildingId` (when given)
   * and its private documents. Former tenants are kept, so collected rent stays correct.
   *
   * Each room is read again inside the transaction that deletes it, so a tenant added on another
   * device in the meantime stops the delete instead of being left without a room. Only documents
   * that exist are deleted: the rules refuse deleting one that isn't there. A transaction can't
   * run a query, so a room added to the building after the list was read is not seen here.
   */
  async function deleteUnits(which: (u: Unit) => boolean, buildingId?: string): Promise<void> {
    const owner = await ownerId();
    const units = (await ownerUnits(owner)).filter(which);
    // Before anything is deleted: a building with one occupied room loses none of its rooms.
    if (units.some((u) => !isEmpty(u))) throw new ManageError("spaceOccupied");
    const chunks: Unit[][] = [];
    for (let i = 0; i < units.length; i += DELETE_CHUNK) chunks.push(units.slice(i, i + DELETE_CHUNK));
    if (chunks.length === 0 && buildingId) chunks.push([]);
    for (const [n, chunk] of chunks.entries()) {
      const last = n === chunks.length - 1;
      const gone = await network(
        runTransaction(db, async (tx) => {
          const rooms = (await Promise.all(chunk.map((u) => tx.get(ref("units", u.id))))).flatMap((x) => {
            const u = x.exists() ? unitFromFirestore(x.id, x.data()) : null;
            return u ? [u] : [];
          });
          if (rooms.some((u) => !isEmpty(u))) throw new ManageError("spaceOccupied");
          const listed = (await Promise.all(rooms.flatMap((u) => (u.listingId ? [tx.get(ref("properties", u.listingId))] : [])))).filter((x) => x.exists());
          // Its private documents (UPI ID, house info) go with it: subcollections outlive their document.
          const withIt = last && buildingId ? [payment(buildingId), house(buildingId), ref("buildings", buildingId)] : [];
          const rest = (await Promise.all(withIt.map((r) => tx.get(r)))).filter((x) => x.exists());
          for (const p of listed) {
            tx.delete(contact(p.id));
            tx.delete(p.ref);
          }
          for (const u of rooms) tx.delete(ref("units", u.id));
          for (const x of rest) tx.delete(x.ref);
          return listed.map((p) => ({ id: p.id, city: str(p.data()?.city) }));
        }),
      );
      for (const l of gone) listingChanged(l);
    }
  }

  const deleteBuilding = (id: string) => deleteUnits((u) => u.buildingId === id, id);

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
    await sent(batch.commit());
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
        // "Mark vacant" is for a bed whose tenant record is gone. A record that is there (the page
        // only failed to load it) still has rent and a deposit on it: the bed stays theirs.
        if (opts.missingTenancyId) {
          const t = await tx.get(ref("tenancies", opts.missingTenancyId));
          if (tenantStillThere(t.exists() ? t.data() : null)) throw new ManageError("spaceOccupied", TENANT_STILL_THERE);
        }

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
    await sent(updateDoc(ref("tenancies", t.id), data));
  }

  /**
   * A rent payment the tenant reported by UPI ("I've paid" + UTR) that waits for an answer:
   * rentMonths/{tenancyId}_{yyyymm} with status SENT. Null when there is none. With `status` PAID
   * it is the report the owner answered "Paid" instead. Asked as a query, not by its id: the rules
   * refuse reading a document that isn't there.
   */
  async function reportedRent(t: Tenancy, month: string, status: "SENT" | "PAID" = "SENT"): Promise<{ id: string; amount: number } | null> {
    const s = await network(
      // The building is named so that a caretaker may ask too (the rules need it to tell whose it is).
      getDocs(query(col("rentMonths"), where("ownerId", "==", t.ownerId), where("buildingId", "==", t.buildingId), where("tenancyId", "==", t.id), where("status", "==", status))),
    );
    const hit = s.docs.find((x) => x.data().month === month);
    return hit ? { id: hit.id, amount: typeof hit.data().amount === "number" ? hit.data().amount : dueFor(t, month) } : null;
  }

  /**
   * Marks a month paid (the amount due) or undoes it. Either way a line is added to the rent
   * history. Marking paid a month the tenant reported by UPI answers that report too, and undoing
   * such a month takes the answer back: the report becomes "Not received", so the tenant can
   * report the month again (left at PAID, they never could).
   */
  async function setPaid(t: Tenancy, month: string, paid: boolean): Promise<void> {
    const who = me();
    const at = now();
    const reported = await reportedRent(t, month, paid ? "SENT" : "PAID");
    if (reported && !paid) {
      const batch = writeBatch(db);
      batch.update(ref("rentMonths", reported.id), { status: "NOT_RECEIVED", markedAt: at, markedBy: who });
      // The same change to the tenancy as an undo of a month marked by hand (below).
      batch.update(ref("tenancies", t.id), {
        [`payments.${month}`]: deleteField(),
        [`paidOn.${month}`]: deleteField(),
        [`paidBy.${month}`]: deleteField(),
        rentLog: arrayUnion(rentChangeToFirestore({ month, paid: false, amount: null, by: who, at })),
        ...by(),
      });
      // The Worker frees the UTR and tells the tenant, as for any "Not received".
      await sent(batch.commit().then(() => event({ type: "rent_marked", id: reported.id })), RENT_WRITE);
      return;
    }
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
      // The tenant is told once the answer has reached the server, also when that takes a while.
      await sent(batch.commit().then(() => event({ type: "rent_marked", id: reported.id })), RENT_WRITE);
      return;
    }
    const amount = paid ? dueFor(t, month) : null;
    await sent(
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
      RENT_WRITE,
    );
  }

  /**
   * The electricity share of a month that was already marked paid when the share was added
   * (the usual order: rent at the start of the month, the meter at its end). Records that the
   * share has been collected too: the payment becomes the full amount due and the rent history
   * gets a line. When the month was paid, and by whom, stay as they were, so a tenant who paid on
   * time doesn't turn into one who paid late.
   */
  async function collectElectricity(t: Tenancy, month: string): Promise<void> {
    const who = me();
    if (electricityNotCollected(t, month) <= 0) return;
    const at = now();
    const amount = dueFor(t, month);
    await sent(
      updateDoc(ref("tenancies", t.id), {
        [`payments.${month}`]: amount,
        rentLog: arrayUnion(rentChangeToFirestore({ month, paid: true, amount, by: who, at })),
        ...by(),
      }),
      RENT_WRITE,
    );
  }

  // ───────────── Move-out notice ─────────────

  const setNotice = (tenancyId: string, notice: MoveOutNotice | null) =>
    sent(updateDoc(ref("tenancies", tenancyId), { notice: noticeToFirestore(notice), ...by() }));

  /**
   * The owner agrees to the date the tenant gave: only `notice.confirmed` is written, and only
   * while the notice read just now is the one on the page. A copy from before the tenant withdrew
   * or moved the date never brings the old notice back.
   */
  async function confirmNotice(t: Tenancy): Promise<void> {
    const seen = t.notice;
    if (!seen || t.leftAt !== null) throw new ManageError("notFound");
    const who = me();
    await network(
      runTransaction(db, async (tx) => {
        const snap = await tx.get(ref("tenancies", t.id));
        const fresh = snap.exists() ? tenancyFromFirestore(t.id, snap.data()) : null;
        if (!fresh?.notice || fresh.leftAt !== null) throw new ManageError("notFound", "This move-out date was withdrawn. Reload the page.");
        if (fresh.notice.date !== seen.date) throw new ManageError("invalid", "The tenant changed the move-out date. Reload the page and check the new one.");
        tx.update(ref("tenancies", t.id), { "notice.confirmed": true, updatedBy: who });
      }),
    );
  }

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
    await sent(setDoc(house(b.id), houseInfoToFirestore(clean, b.ownerId)));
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
    if (v !== "") return sent(setDoc(payment(buildingId), { ownerId: owner, upiId: v }));
    if ((await network(getDoc(payment(buildingId)))).exists()) await sent(deleteDoc(payment(buildingId)));
  }

  /**
   * The building's weekly menu; the listings of its rooms show it too. Only `foodMenu` is written,
   * to the building and to each listing in one batch: the name, photos and description on the
   * caller's copy of the building may be old, and are not this screen's to write.
   */
  async function saveFoodMenu(b: Building, menu: FoodMenuDoc): Promise<void> {
    me();
    const listings = await ownerListings(b.ownerId);
    const units = await ownerUnits(b.ownerId, b.id);
    const shown = foodMenuToFirestore(b.food ? menu : {});
    const writes: Write[] = [{ apply: (batch) => batch.update(ref("buildings", b.id), { foodMenu: foodMenuToFirestore(menu) }) }];
    for (const u of units) {
      const p = u.listingId ? listings.get(u.listingId) : undefined;
      if (!p) continue;
      writes.push({ apply: (batch) => batch.update(ref("properties", p.id), { foodMenu: shown }), then: () => listingChanged({ id: p.id, city: p.location.city }) });
    }
    await commitAll(writes);
  }

  /**
   * Photos of what was served (buildings.foodPhotos, the last week by day and meal), which tenants
   * living there see beside the menu. Under the shared rules only the owner can write the field.
   */
  async function saveFoodPhotos(b: Building, photos: FoodPhotos): Promise<void> {
    me();
    await sent(updateDoc(ref("buildings", b.id), { foodPhotos: foodPhotosToFirestore(photos) }));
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
    // The email is added to whatever is invited now (not to this page's copy of the list), with the
    // owner's numbers in the same write, so the caretaker can put rooms online with them.
    const c = who.settings.contact;
    await sent(updateDoc(ref("buildings", b.id), { memberEmails: arrayUnion(e), ownerContact: { phone: c.phone, whatsapp: c.whatsapp, method: c.method } }));
  }

  async function cancelCaretakerInvite(b: Building, email: string): Promise<void> {
    await ownerId();
    await sent(updateDoc(ref("buildings", b.id), { memberEmails: arrayRemove(email) }));
  }

  /** Their access ends at once. */
  async function removeCaretaker(b: Building, caretakerUid: string): Promise<void> {
    await ownerId();
    await sent(updateDoc(ref("buildings", b.id), { [`members.${caretakerUid}`]: deleteField() }));
  }

  /**
   * The signed-in caretaker stops looking after a place (also one that is paused): they take
   * themselves, and their name, off the building, which is all the rules let a caretaker change
   * there. The same write the app makes when a caretaker deletes their account.
   */
  async function leaveCaretaking(buildingId: string): Promise<void> {
    const who = me();
    await sent(updateDoc(ref("buildings", buildingId), { [`members.${who}`]: deleteField(), [`memberNames.${who}`]: deleteField() }), {
      denied: "Couldn’t take you off this place. You may have been removed already: reload the page.",
    });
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
        await sent(setDoc(ref("invites", invite.code), inviteToFirestore(invite)));
        return invite;
      } catch (e) {
        // Pending: this code is already on its way, so another one is never made on top of it.
        if (e instanceof ManageError && (e.kind === "network" || e.kind === "pending")) throw e;
        last = e;
      }
    }
    throw last;
  }

  const deleteInvite = (code: string) => sent(deleteDoc(ref("invites", code)));

  // ───────────── Reminders ─────────────

  /** Stops reminders until `until` (the promised day, from tomorrow up to 60 days after). */
  async function pauseReminders(t: Tenancy, reason: string, until: Date): Promise<void> {
    const day = pauseDay(until, now());
    if (day === null) throw new ManageError("invalid", "Choose a day from tomorrow up to 60 days ahead.");
    await sent(updateDoc(ref("tenancies", t.id), { reminderPause: { reason: reason.trim(), until: day }, ...by() }));
  }

  const resumeReminders = (t: Tenancy) => sent(updateDoc(ref("tenancies", t.id), { reminderPause: null, ...by() }));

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
    await sent(updateDoc(ref("tenancies", t.id), { depositRecord: depositRecordToFirestore(record), ...by() }));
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
    // "Paid" adds a rent-history line, which the rules time; "Not received" has no such limit.
    await sent(batch.commit().then(() => event({ type: "rent_marked", id: rent.id })), received ? RENT_WRITE : { denied: RENT_DENIED });
  }

  return {
    newId,
    editor,
    observeAccount,
    observePlanRequest,
    requestPlan,
    withdrawPlanRequest: () => sent(deleteDoc(ref("planRequests", me()))),
    houseInfo,
    saveHouseInfo,
    upiId,
    saveUpiId,
    saveFoodMenu,
    saveFoodPhotos,
    inviteCaretaker,
    cancelCaretakerInvite,
    removeCaretaker,
    leaveCaretaking,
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
    collectElectricity,
    /** The owner records (or changes) the day `t` moves out; it counts as confirmed. */
    recordNotice: (t: Tenancy, day: Date) => {
      const notice = recordedNotice(t, day, now());
      return editNotice(t, notice, (b) => (b.toLet ? bed({ tenancyId: t.id, toLet: true, from: notice.date }) : b));
    },
    /** The owner agrees to the date the tenant gave. */
    confirmNotice,
    /** The tenant is staying after all: the notice goes, and so does a listing made for their space. */
    cancelNotice: (t: Tenancy) => editNotice(t, null, () => bed({ tenancyId: t.id })),
    listFromMoveOut: (t: Tenancy) => run(t.unitId, listFromMoveOut(t)),
  };
}
