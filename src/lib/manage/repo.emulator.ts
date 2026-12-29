/**
 * The Manage repository against the Firebase emulators with the real firestore.rules:
 * `npm run test:rules`. Every scenario writes what the app writes, signed in as a real
 * (emulator) user, so a field the rules refuse fails here instead of in production.
 */
import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import { initializeApp as initAdmin } from "firebase-admin/app";
import { FieldValue, getFirestore as adminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { beforeAll, describe, expect, test } from "vitest";
import { DAY_MS, monthKey } from "./models";
import { type BuildingInput, type OwnerData, WorkerError, type WorkerEvent, createManageRepo } from "./repo";

const PROJECT = "demo-easystay";
const [fsHost, fsPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

const app = initializeApp({ projectId: PROJECT, apiKey: "fake-api-key" });
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, fsHost, Number(fsPort));
/** The Admin SDK skips the rules: it plays EasyStay (approving owners) and the Worker. */
const admin = adminFirestore(initAdmin({ projectId: PROJECT }));

const events: WorkerEvent[] = [];
// Real time: the rules compare rent-history lines and listing expiry with the server clock.
let clock = Date.now();
/** The Worker's answers, per call type; a call without one fails as the real Worker would offline. */
const worker: Record<string, (payload: Record<string, unknown>) => Record<string, unknown>> = {};
const calls: { type: string; payload: Record<string, unknown> }[] = [];
const repo = createManageRepo({
  db,
  uid: () => auth.currentUser?.uid ?? null,
  now: () => clock,
  event: (e) => events.push(e),
  call: async (type, payload = {}) => {
    calls.push({ type, payload });
    const answer = worker[type];
    if (!answer) throw new WorkerError(0, "offline");
    return answer(payload);
  },
});

const run = Date.now();
const PASSWORD = "correct horse battery";
async function account(name: string, role: string | null): Promise<string> {
  const { user } = await createUserWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);
  await admin.doc(`users/${user.uid}`).set({
    name,
    ...(role ? { role } : {}),
    ownerSettings: { contactNumber: "+91 98765 43210", whatsappNumber: null, contactMethod: "BOTH", visitSlots: ["10-12"] },
  });
  return user.uid;
}
const signInAs = (name: string) => signInWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);

const read = async (path: string) => (await admin.doc(path).get()).data();
const load = (owner: string) => repo.loadOwner(owner);
/** The live subscription's first complete emission. */
const observeOnce = (owner: string) =>
  new Promise<OwnerData>((resolve, reject) => {
    const stop = repo.observeOwner(
      owner,
      (d) => {
        stop();
        resolve(d);
      },
      reject,
    );
  });

const input = (over: Partial<BuildingInput> = {}): BuildingInput => ({
  name: "Sunrise PG",
  location: { city: "Hyderabad", state: "Telangana", locality: "Madhapur", houseNumber: "12-3", landmark: "Near metro", pinCode: "500081", latitude: 17.44, longitude: 78.39 },
  gender: "ANYONE",
  photoUrls: ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg"],
  furnishing: "SEMI",
  food: true,
  amenities: ["WIFI"],
  electricity: "INCLUDED",
  description: "Clean rooms",
  ...over,
});
const tenant = { name: "Asha Rao", phone: "9876543210", rent: 8000, deposit: 5000, joinedAt: clock, dueDay: 5 };

let owner: string;
let buildingId: string;

beforeAll(async () => {
  await account("pending", "pending");
  await account("other", "owner");
  owner = await account("owner", "owner");
});

describe("the rules are really on", () => {
  test("someone waiting for verification can't create a building", async () => {
    await signInAs("pending");
    await expect(repo.saveBuilding(input(), "PG", null)).rejects.toThrow(/can't manage/);
    const uid = auth.currentUser!.uid;
    await expect(setDoc(doc(db, "buildings", "sneaky"), { ownerId: uid, name: "x", kind: "PG" })).rejects.toMatchObject({ code: "permission-denied" });
  });
});

describe("an owner's property, start to finish", () => {
  test("creates a building and its rooms", async () => {
    await signInAs("owner");
    buildingId = await repo.saveBuilding(input(), "PG", null, { floors: [{ floor: 1, rooms: 2 }] });
    const d = await observeOnce(owner);
    expect(d.buildings).toHaveLength(1);
    await repo.addUnits(d.buildings[0], { floor: 1, numbers: ["101", "102"], type: "PG_HOSTEL", size: "SHARING_2", rent: 8000, deposit: 5000 });
    const after = await load(owner);
    expect(after.units.map((u) => u.number).sort()).toEqual(["101", "102"]);
    await expect(repo.addUnits(d.buildings[0], { floor: 1, numbers: ["101"], type: "PG_HOSTEL", size: "SHARING_2", rent: 8000, deposit: null })).rejects.toThrow(/already used/);
  });

  test("To-Let creates the listing with the owner's numbers, and the feed is told", async () => {
    const unit = (await load(owner)).units.find((u) => u.number === "101")!;
    events.length = 0;
    await repo.makeToLet(unit.id);
    const u = (await load(owner)).units.find((x) => x.id === unit.id)!;
    expect(u.listingId).toBeTruthy();
    expect(await read(`units/${unit.id}`)).toMatchObject({ toLetCount: 2 });
    expect(await read(`properties/${u.listingId}`)).toMatchObject({
      ownerId: owner,
      name: "Sunrise PG · Room 101",
      status: "ACTIVE",
      unitId: unit.id,
      availableBeds: 2,
      city: "Hyderabad",
      expiresAt: NO_EXPIRY_MS,
      totalViews: 0,
    });
    expect(await read(`properties/${u.listingId}/private/contact`)).toEqual({ phone: "+91 98765 43210", whatsapp: null, method: "BOTH", ownerId: owner });
    expect(events).toEqual([{ type: "listing", id: u.listingId, city: "Hyderabad" }]);
  });

  test("tenants fill the beds; the listing follows and reads Rented when full", async () => {
    const unit = (await load(owner)).units.find((u) => u.number === "101")!;
    await repo.addTenant(unit.id, "A", tenant);
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ status: "ACTIVE", availableBeds: 1 });
    await repo.addTenant(unit.id, "B", { ...tenant, name: "Meera" });
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ status: "RENTED", availableBeds: 0 });
    const d = await load(owner);
    expect(d.tenancies).toHaveLength(2);
    expect(d.tenancies.find((t) => t.bed === "A")).toMatchObject({ name: "Asha Rao", phone: "+91 98765 43210", updatedBy: owner, dueDay: 5, leftAt: null });
    await expect(repo.addTenant(unit.id, "A", tenant)).rejects.toThrow(/tenant is staying/);
    await expect(repo.deleteUnit(unit.id)).rejects.toThrow(/tenant is staying/);
  });

  test("mark paid and undo both stay in the rent history", async () => {
    const month = monthKey(clock);
    let t = (await load(owner)).tenancies.find((x) => x.bed === "A")!;
    await repo.setPaid(t, month, true);
    t = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    expect(t.payments).toEqual({ [month]: 8000 });
    expect(t.paidBy).toEqual({ [month]: owner });
    clock += 60_000;
    await repo.setPaid(t, month, false);
    t = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    expect(t.payments).toEqual({});
    expect(t.rentLog.map((l) => [l.paid, l.amount])).toEqual([
      [true, 8000],
      [false, null],
    ]);
  });

  test("an electricity share added after the month was paid is collected without changing when it was paid", async () => {
    const month = monthKey(clock);
    let t = (await load(owner)).tenancies.find((x) => x.bed === "A")!;
    clock += 1_000; // a rent-history line is told apart by its time
    await repo.setPaid(t, month, true);
    t = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    const paidOn = t.paidOn[month];
    // The meter reading arrives later (the tools write the share; here the server stands in).
    await admin.doc(`tenancies/${t.id}`).update({ [`electricity.${month}`]: 500 });
    t = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    expect(t.payments[month]).toBe(8000);
    clock += 1_000; // a rent-history line is told apart by its time
    await repo.collectElectricity(t, month);
    t = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    expect(t.payments[month]).toBe(8500);
    expect(t.paidOn[month]).toBe(paidOn);
    expect(t.rentLog.at(-1)).toMatchObject({ month, paid: true, amount: 8500, by: owner });
    // Nothing left to collect: a second call writes nothing.
    const lines = t.rentLog.length;
    await repo.collectElectricity(t, month);
    expect((await load(owner)).tenancies.find((x) => x.id === t.id)!.rentLog).toHaveLength(lines);
    // Leave the month as the tests below expect it.
    await admin.doc(`tenancies/${t.id}`).update({ [`electricity.${month}`]: FieldValue.delete() });
    clock += 1_000; // a rent-history line is told apart by its time
    await repo.setPaid((await load(owner)).tenancies.find((x) => x.id === t.id)!, month, false);
  });

  test("marking paid a month the tenant reported by UPI answers the report", async () => {
    const month = monthKey(clock);
    const t = (await load(owner)).tenancies.find((x) => x.bed === "B")!;
    // The Worker writes the tenant's "I've paid".
    await admin.doc(`rentMonths/${t.id}_${month}`).set({ tenancyId: t.id, buildingId, ownerId: owner, tenantUid: "tenant-uid", month, amount: 8000, status: "SENT", utr: "123456789012", sentAt: clock });
    events.length = 0;
    await repo.setPaid(t, month, true);
    expect(await read(`rentMonths/${t.id}_${month}`)).toMatchObject({ status: "PAID", markedBy: owner });
    expect((await read(`tenancies/${t.id}`))?.payments).toEqual({ [month]: 8000 });
    expect(events).toEqual([{ type: "rent_marked", id: `${t.id}_${month}` }]);
  });

  test("undoing a month confirmed from a UPI report takes the answer back, so the tenant can report again", async () => {
    const month = monthKey(clock);
    const t = (await load(owner)).tenancies.find((x) => x.bed === "B")!;
    expect(await read(`rentMonths/${t.id}_${month}`)).toMatchObject({ status: "PAID" });
    const lines = t.rentLog.length;
    events.length = 0;
    clock += 1_000; // a rent-history line is told apart by its time
    await repo.setPaid(t, month, false);
    // Both in one write: the report is "Not received" and the payment is off the tenancy.
    expect(await read(`rentMonths/${t.id}_${month}`)).toMatchObject({ status: "NOT_RECEIVED", markedBy: owner, amount: 8000, utr: "123456789012" });
    const after = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    expect(after.payments).toEqual({});
    expect(after.paidOn).toEqual({});
    expect(after.rentLog.slice(lines).map((l) => [l.month, l.paid, l.amount])).toEqual([[month, false, null]]);
    // The Worker hears of it: it frees the UTR and tells the tenant.
    expect(events).toEqual([{ type: "rent_marked", id: `${t.id}_${month}` }]);

    // A month marked by hand has no answered report: its undo touches the tenancy only, as before.
    events.length = 0;
    clock += 1_000;
    await repo.setPaid(after, month, true);
    expect((await read(`tenancies/${t.id}`))?.payments).toEqual({ [month]: 8000 });
    clock += 1_000;
    await repo.setPaid((await load(owner)).tenancies.find((x) => x.id === t.id)!, month, false);
    expect((await read(`tenancies/${t.id}`))?.payments).toEqual({});
    expect(await read(`rentMonths/${t.id}_${month}`)).toMatchObject({ status: "NOT_RECEIVED" });
    expect(events).toEqual([]);
    // As the suite left it before: paid.
    clock += 1_000;
    await repo.setPaid((await load(owner)).tenancies.find((x) => x.id === t.id)!, month, true);
  });

  test("editing a tenant keeps payments", async () => {
    const t = (await load(owner)).tenancies.find((x) => x.bed === "B")!;
    await repo.updateTenant(t, { ...tenant, name: "Meera K", rent: 8500, dueDay: 10 });
    expect(await read(`tenancies/${t.id}`)).toMatchObject({ name: "Meera K", rent: 8500, dueDay: 10, payments: t.payments });
  });

  test("a tenant's move-out date is confirmed as it stands now, never brought back from an old copy", async () => {
    const t = (await load(owner)).tenancies.find((x) => x.bed === "B")!;
    const day = new Date(clock + 20 * DAY_MS);
    const date = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    // The Worker writes the tenant's notice.
    const given = { date, givenAt: clock, by: "TENANT", confirmed: false };
    await admin.doc(`tenancies/${t.id}`).update({ notice: given });
    const seen = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    // The tenant withdraws it while the owner's page still shows it.
    await admin.doc(`tenancies/${t.id}`).update({ notice: null });
    await expect(repo.confirmNotice(seen)).rejects.toThrow(/withdrawn/);
    expect((await read(`tenancies/${t.id}`))?.notice).toBeNull();
    // ...or moves it to another day.
    await admin.doc(`tenancies/${t.id}`).update({ notice: { ...given, date: date + DAY_MS } });
    await expect(repo.confirmNotice(seen)).rejects.toThrow(/changed the move-out date/);
    await admin.doc(`tenancies/${t.id}`).update({ notice: given });
    await repo.confirmNotice(seen);
    expect((await read(`tenancies/${t.id}`))?.notice).toEqual({ ...given, confirmed: true });
    await admin.doc(`tenancies/${t.id}`).update({ notice: null });
  });

  test("Mark vacant is refused while the tenant's record is there, and frees a bed whose record is gone", async () => {
    const t = (await load(owner)).tenancies.find((x) => x.bed === "B")!;
    await expect(repo.freeMissingSpace(t.unitId, "B", t.id)).rejects.toThrow("This tenant's record still exists. Reload the page.");
    expect((await read(`units/${t.unitId}`))?.beds.B.tenancyId).toBe(t.id);
    // A bed left pointing at a record that no longer exists.
    await admin.doc(`units/${t.unitId}`).update({ "beds.B.tenancyId": "gone" });
    await repo.freeMissingSpace(t.unitId, "B", "gone");
    expect((await read(`units/${t.unitId}`))?.beds.B.tenancyId).toBeNull();
    await admin.doc(`units/${t.unitId}`).update({ "beds.B.tenancyId": t.id });
  });

  test("a move-out date can be recorded, listed ahead and cancelled", async () => {
    let t = (await load(owner)).tenancies.find((x) => x.bed === "A")!;
    await repo.recordNotice(t, new Date(clock + 10 * DAY_MS));
    t = (await load(owner)).tenancies.find((x) => x.id === t.id)!;
    expect(t.notice).toMatchObject({ byTenant: false, confirmed: true });
    await repo.listFromMoveOut(t);
    const unit = (await load(owner)).units.find((u) => u.id === t.unitId)!;
    expect(unit.beds.A).toEqual({ tenancyId: t.id, toLet: true, from: t.notice!.date });
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ status: "ACTIVE", availableBeds: 1, availableFrom: t.notice!.date });
    await repo.cancelNotice(t);
    expect((await read(`tenancies/${t.id}`))?.notice).toBeNull();
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ status: "RENTED", availableBeds: 0 });
  });

  test("vacating ends the stay and can put the bed back online", async () => {
    const t = (await load(owner)).tenancies.find((x) => x.bed === "A")!;
    clock += 60_000; // never far from the server clock: the rules cap a listing's expiry at 16 days from now
    await repo.vacate(t, { toLet: true, reason: "MOVED_CITY" });
    expect(await read(`tenancies/${t.id}`)).toMatchObject({ leftAt: clock, endReason: "MOVED_CITY" });
    const unit = (await load(owner)).units.find((u) => u.id === t.unitId)!;
    expect(unit.beds.A).toEqual({ tenancyId: null, toLet: true, from: null });
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ status: "ACTIVE", availableBeds: 1, publishedAt: clock });
    // Stop offering it: the room is neither full nor offered, so the listing pauses.
    await repo.stopToLet(unit.id);
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ status: "PAUSED", availableBeds: 0 });
  });

  test("editing the building updates its rooms' listings", async () => {
    const d = await load(owner);
    await repo.saveBuilding(input({ name: "Sunrise Residency" }), "PG", d.buildings[0]);
    const unit = d.units.find((u) => u.number === "101")!;
    expect(await read(`properties/${unit.listingId}`)).toMatchObject({ name: "Sunrise Residency · Room 101", status: "PAUSED" });
    await expect(repo.saveBuilding(input({ photoUrls: [] }), "PG", d.buildings[0])).resolves.toBe(buildingId); // nothing is live
  });

  test("another verified owner can't touch it", async () => {
    const unit = (await load(owner)).units.find((u) => u.number === "101")!;
    await signInAs("other");
    await expect(repo.makeToLet(unit.id)).rejects.toThrow(); // can't even read it
    await expect(setDoc(doc(db, "units", unit.id), { ownerId: auth.currentUser!.uid, buildingId }, { merge: true })).rejects.toMatchObject({ code: "permission-denied" });
    await expect(getDoc(doc(db, "tenancies", (await admin.collection("tenancies").limit(1).get()).docs[0].id))).rejects.toMatchObject({ code: "permission-denied" });
    await signInAs("owner");
  });

  test("a room with a tenant is never deleted; an empty one is, and deleting it twice is harmless", async () => {
    const d = await load(owner);
    await repo.addUnits(d.buildings[0], { floor: 2, numbers: ["201"], type: "PG_HOSTEL", size: "SHARING_2", rent: 8000, deposit: null });
    const room = (await load(owner)).units.find((u) => u.number === "201")!;
    await repo.addTenant(room.id, "A", { ...tenant, name: "Late Arrival" });
    await expect(repo.deleteUnit(room.id)).rejects.toThrow(/tenant is staying/);
    expect(await read(`units/${room.id}`)).toBeDefined();
    const late = (await load(owner)).tenancies.find((x) => x.name === "Late Arrival")!;
    await repo.vacate(late, { toLet: false });
    await repo.deleteUnit(room.id);
    expect(await read(`units/${room.id}`)).toBeUndefined();
    // Deleting it again (it is gone on this device's copy too) is not an error.
    await repo.deleteUnit(room.id);
  });

  test("an empty room and then the building can be deleted; former tenants are kept", async () => {
    const d = await load(owner);
    const b = d.tenancies.find((x) => x.bed === "B" && x.leftAt === null)!;
    await repo.vacate(b, { toLet: false });
    const unit101 = d.units.find((u) => u.number === "101")!;
    await repo.deleteBuilding(buildingId);
    const after = await load(owner);
    expect(after.buildings).toHaveLength(0);
    expect(after.units).toHaveLength(0);
    expect(after.listings).toHaveLength(0);
    expect(after.tenancies).toHaveLength(3);
    expect(await read(`properties/${unit101.listingId}/private/contact`)).toBeUndefined();
    await signOut(auth);
  });
});
