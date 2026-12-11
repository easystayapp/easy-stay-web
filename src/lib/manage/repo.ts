/**
 * Buildings, units and tenancies in Firestore, through the client SDK under the shared security
 * rules: the same path the app uses, so both follow one rulebook.
 *
 * A port of the app's `lib/data/firebase_management_repository.dart` plus the parts of
 * `ManagementUseCases` that need data. It takes the Firestore instance, so the same code runs in
 * the browser and, in tests, against the emulator with the real rules.
 */
import {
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
  DAY_MS,
  type DepositRecord,
  type EndReason,
  type FoodMenuDoc,
  INVITE_DAYS,
  type Invite,
  type Listing,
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
  tenantInputValid,
  toLetCount,
} from "./models";
import { type Entitlement, type PlanRequest, type PlanTier, entitlementFromUser } from "./plans";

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
    if (code === "permission-denied") throw new ManageError("ownerToolsOff", "EasyStay refused this change. Check that your owner account is verified, then try again.");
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

  /** The owner's buildings, units, tenancies and listings, kept current. Calls back once all four have loaded. */
  function observeOwner(owner: string, onData: (d: OwnerData) => void, onError: (e: Error) => void): Unsubscribe {
    const state: Partial<OwnerData> = {};
    const emit = () => {
      if (state.buildings && state.units && state.tenancies && state.listings) onData(state as OwnerData);
    };
    const watch = <K extends keyof OwnerData>(key: K, name: keyof typeof COLLECTIONS, map: (id: string, d: Doc) => OwnerData[K][number] | null) =>
      onSnapshot(
        query(col(name), where("ownerId", "==", owner)),
        (s) => {
          state[key] = s.docs.flatMap((x) => map(x.id, x.data()) ?? []) as OwnerData[K];
          emit();
        },
        onError,
      );
    const stops = [
      watch("buildings", "buildings", buildingFromFirestore),
      watch("units", "units", unitFromFirestore),
      watch("tenancies", "tenancies", tenancyFromFirestore),
      watch("listings", "properties", (id, d) => listingFromFirestore(id, d, now())),
    ];
    return () => stops.forEach((stop) => stop());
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
      getDocs(query(col("rentMonths"), where("ownerId", "==", t.ownerId), where("tenancyId", "==", t.id), where("status", "==", "SENT"))),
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
    if (!houseInfoValid(clean)) throw new ManageError("invalid", "Check the house info: each number needs a name and at least 10 digits.");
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

  /** Invites `email` to manage `b`. They sign in to the app with that email and accept there. */
  async function inviteCaretaker(b: Building, email: string, myEmail: string | null): Promise<void> {
    const who = await editor();
    const e = email.trim().toLowerCase();
    if (!who.ownerToolsOn || !who.settings || b.ownerId !== who.id) throw new ManageError("ownerToolsOff");
    if (!EMAIL_PATTERN.test(e) || e === myEmail?.toLowerCase()) throw new ManageError("invalid", "Enter the caretaker’s email address (not your own).");
    if (b.caretakerEmails.includes(e)) return;
    if (b.caretakerEmails.length >= MAX_CARETAKER_INVITES) throw new ManageError("invalid", `Up to ${MAX_CARETAKER_INVITES} invites can wait at a time.`);
    // Caretakers come with Multi-user (or the free trial).
    if (!(await teamOn())) throw new ManageError("planRequired", "Caretakers come with the Multi-user plan.");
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

  function observeInvites(owner: string, onData: (all: Invite[]) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(query(col("invites"), where("ownerId", "==", owner)), (s) => onData(s.docs.map((x) => inviteFromFirestore(x.id, x.data()))), onError);
  }

  /**
   * A code for `t` to enter under My Stay in the app: `open` when there is one, otherwise a new
   * one that works once, for 7 days.
   */
  async function inviteTenant(t: Tenancy, open?: Invite): Promise<Invite> {
    me();
    if (t.leftAt !== null || t.linkedUid !== null) throw new ManageError("invalid", "This tenant is already on the app, or has moved out.");
    if (open) return open;
    const at = now();
    let last: unknown;
    // A taken code (one in a million) is refused; try another.
    for (let attempt = 0; attempt < 4; attempt++) {
      const invite: Invite = { code: newInviteCode(), ownerId: t.ownerId, tenancyId: t.id, buildingId: t.buildingId, createdAt: at, expiresAt: at + INVITE_DAYS * DAY_MS, usedBy: null };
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
  function observeRentToConfirm(owner: string, onData: (all: RentMonth[]) => void, onError: (e: Error) => void): Unsubscribe {
    return onSnapshot(
      query(col("rentMonths"), where("ownerId", "==", owner), where("status", "==", "SENT")),
      (s) => onData(s.docs.flatMap((x) => rentMonthFromFirestore(x.id, x.data()) ?? []).sort((a, b) => a.sentAt - b.sentAt)),
      onError,
    );
  }

  /**
   * Paid: the money is in the owner's account (also recorded in the tenancy's payments).
   * Not received: the tenant is told and can report again.
   */
  async function answerRent(rent: RentMonth, received: boolean): Promise<void> {
    const who = me();
    const at = now();
    const batch = writeBatch(db);
    batch.update(ref("rentMonths", rent.id), { status: received ? "PAID" : "NOT_RECEIVED", markedAt: at, markedBy: who });
    if (received) {
      batch.update(ref("tenancies", rent.tenancyId), {
        [`payments.${rent.month}`]: rent.amount,
        [`paidOn.${rent.month}`]: at,
        [`paidBy.${rent.month}`]: who,
        rentLog: arrayUnion(rentChangeToFirestore({ month: rent.month, paid: true, amount: rent.amount, by: who, at })),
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
    addTenant: (unitId: string, bedKey: string, input: TenantInput) => run(unitId, addTenant(unitId, bedKey, input, newId(), now())),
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
