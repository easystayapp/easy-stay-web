/**
 * Caretaker mode against the Firebase emulators with the real firestore.rules (`npm run
 * test:rules`): what someone who looks after a building for its owner can load and change, and
 * what stays the owner's. The Admin SDK plays the Worker (it accepts the invite, sets teamUntil).
 */
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, updateDoc } from "firebase/firestore";
import { beforeAll, describe, expect, test } from "vitest";
import type { BoardNotice, Complaint } from "./community";
import type { RentMonth } from "./extras";
import { type Building, DAY_MS, type Invite, monthKey } from "./models";
import type { Expense, TenantDoc } from "./premium";
import { type BuildingInput, type Caretaking, type OwnerData, type Scope, WorkerError, createManageRepo } from "./repo";
import { createToolsRepo } from "./repo-tools";

const PROJECT = "demo-easystay";
const [fsHost, fsPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

const app = initializeApp({ projectId: PROJECT, apiKey: "fake-api-key" });
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, fsHost, Number(fsPort));
const admin = adminFirestore(initAdmin({ projectId: PROJECT }));

const calls: { type: string; payload: Record<string, unknown> }[] = [];
/** The Worker's answers per call type; a call without one fails as the real Worker would offline. */
const worker: Record<string, (payload: Record<string, unknown>) => Record<string, unknown>> = {};
const deps = {
  db,
  uid: () => auth.currentUser?.uid ?? null,
  now: () => Date.now(),
  event: () => {},
  call: async (type: string, payload: Record<string, unknown> = {}) => {
    calls.push({ type, payload });
    const answer = worker[type];
    if (!answer) throw new WorkerError(0, "offline");
    return answer(payload);
  },
};
const repo = createManageRepo(deps);
const tools = createToolsRepo(deps);

const run = Date.now();
const PASSWORD = "correct horse battery";
const OWNER_SETTINGS = { contactNumber: "+91 98765 43210", whatsappNumber: null, contactMethod: "BOTH", visitSlots: ["10-12", "16-18"] };
async function account(name: string, user: Record<string, unknown>): Promise<string> {
  const created = await createUserWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);
  await admin.doc(`users/${created.user.uid}`).set({ name, ...user });
  return created.user.uid;
}
const signInAs = (name: string) => signInWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);
const read = async (path: string) => (await admin.doc(path).get()).data();
/** The first emission of a live query that `ok` accepts (an earlier one can come from the local cache). */
function first<T>(subscribe: (onData: (v: T) => void, onError: (e: Error) => void) => () => void, ok: (v: T) => boolean = () => true): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let stop: (() => void) | null = null;
    let done = false;
    stop = subscribe((v) => {
      if (done || !ok(v)) return;
      done = true;
      setTimeout(() => stop?.(), 0);
      resolve(v);
    }, reject);
  });
}

const input = (name: string): BuildingInput => ({
  name,
  location: { city: "Hyderabad", state: "Telangana", locality: "Madhapur", houseNumber: "7", landmark: "", pinCode: "500081", latitude: 17.44, longitude: 78.39 },
  gender: "ANYONE",
  photoUrls: ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg"],
  furnishing: "SEMI",
  food: true,
  amenities: ["WIFI"],
  electricity: "METERED",
  description: "",
});

let owner: string;
let ravi: string;
/** The building Ravi looks after, and one of the same owner he doesn't. */
let cared: string;
let notCared: string;
const TENANT_UID = `tenant-c-${run}`;
const scope = (): Scope => ({ owner: null, cared: [cared] });
const caring = () => first<Caretaking>((onData, onError) => repo.observeCaretaking(ravi, onData, onError));
const managed = (ok: (d: OwnerData) => boolean = () => true) => first<OwnerData>((onData, onError) => repo.observeManaged(null, [{ id: cared, ownerId: owner }], onData, onError), ok);
const building = async (): Promise<Building> => (await caring()).working.find((b) => b.id === cared)!;
/** What the Worker keeps on the building: until when its caretakers may work. */
const teamUntil = (at: number) => admin.doc(`buildings/${cared}`).update({ teamUntil: at });
const trialEnds = (at: number) => admin.doc(`users/${owner}`).update({ trialEndsAt: at });

beforeAll(async () => {
  ravi = await account("ravi", { role: "pending" });
  owner = await account("owner-c", { role: "owner", ownerSettings: OWNER_SETTINGS, trialEndsAt: Date.now() + 30 * DAY_MS });
  await signInAs("owner-c");
  cared = await repo.saveBuilding(input("Lake View PG"), "PG", null, { floors: [{ floor: 1, rooms: 2 }] });
  notCared = await repo.saveBuilding(input("Hill Top PG"), "PG", null, { floors: [{ floor: 1, rooms: 1 }] });
  const all = async () => repo.loadOwner(owner);
  await repo.addUnits((await all()).buildings.find((b) => b.id === cared)!, { floor: 1, numbers: ["101"], type: "PG_HOSTEL", size: "SHARING_2", rent: 9000, deposit: 6000 });
  await repo.addUnits((await all()).buildings.find((b) => b.id === notCared)!, { floor: 1, numbers: ["501"], type: "PG_HOSTEL", size: "SHARING_2", rent: 7000, deposit: null });
  const units = (await all()).units;
  const room = units.find((u) => u.buildingId === cared)!;
  await repo.addTenant(room.id, "A", { name: "Asha Rao", phone: "9876543210", rent: 9000, deposit: 6000, joinedAt: Date.now() - 45 * DAY_MS, dueDay: 5 });
  // The owner's other building has a room online: not the caretaker's business.
  await repo.makeToLet(units.find((u) => u.buildingId === notCared)!.id);
  // The Worker's part: Ravi accepted the invite, and the owner's trial lets caretakers work.
  await admin.doc(`buildings/${cared}`).update({
    members: { [ravi]: "caretaker" },
    memberNames: { [ravi]: "Ravi" },
    teamUntil: Date.now() + 30 * DAY_MS,
    ownerContact: { phone: "+91 98765 43210", whatsapp: null, method: "BOTH" },
    ownerName: "Meera",
  });
  await signInAs("ravi");
});

describe("what a caretaker loads", () => {
  test("the buildings they look after, working while the owner's team time lasts", async () => {
    const c = await caring();
    expect(c.working.map((b) => [b.name, b.ownerName, b.ownerId])).toEqual([["Lake View PG", "Meera", owner]]);
    expect(c.paused).toEqual([]);
    expect(c.working[0].caretakers).toEqual({ [ravi]: "Ravi" });
  });

  test("the rooms, tenants and listings of those buildings only", async () => {
    const d = await managed();
    expect(d.buildings).toEqual([]); // their own: none
    expect(d.units.map((u) => u.number)).toEqual(["101"]);
    expect(d.tenancies.map((t) => t.name)).toEqual(["Asha Rao"]);
    // Hill Top's listing is public, but it isn't a room of Lake View.
    expect(d.listings).toEqual([]);
  });

  test("someone who looks after nothing loads nothing", async () => {
    await signInAs("owner-c");
    expect(await first<Caretaking>((onData, onError) => repo.observeCaretaking(owner, onData, onError))).toEqual({ working: [], paused: [] });
    await signInAs("ravi");
  });
});

describe("what a caretaker may do", () => {
  test("adds rooms and tenants, for the owner", async () => {
    await repo.addUnits(await building(), { floor: 1, numbers: ["102"], type: "PG_HOSTEL", size: "SHARING_2", rent: 8500, deposit: null });
    const d = await managed((x) => x.units.length === 2);
    const room = d.units.find((u) => u.number === "102")!;
    expect(room.ownerId).toBe(owner);
    await expect(repo.addUnits(await building(), { floor: 1, numbers: ["102"], type: "PG_HOSTEL", size: "SHARING_2", rent: 8500, deposit: null })).rejects.toThrow(/already used/);
    await repo.addTenant(room.id, "A", { name: "Bina Shah", phone: "9876543211", rent: 8500, deposit: 0, joinedAt: Date.now() - 40 * DAY_MS, dueDay: 5 });
    const bina = (await managed((x) => x.tenancies.length === 2)).tenancies.find((t) => t.name === "Bina Shah")!;
    expect(bina.ownerId).toBe(owner);
    expect((await read(`tenancies/${bina.id}`))?.updatedBy).toBe(ravi);
  });

  test("marks rent paid, and the record says who did", async () => {
    const asha = (await managed()).tenancies.find((t) => t.name === "Asha Rao")!;
    const month = monthKey(Date.now());
    await repo.setPaid(asha, month, true);
    const saved = await read(`tenancies/${asha.id}`);
    expect(saved?.payments[month]).toBe(9000);
    expect(saved?.paidBy[month]).toBe(ravi);
    await repo.setPaid(asha, month, false);
    expect((await read(`tenancies/${asha.id}`))?.payments[month]).toBeUndefined();
  });

  test("answers rent a tenant reported by UPI", async () => {
    const asha = (await managed()).tenancies.find((t) => t.name === "Asha Rao")!;
    const month = monthKey(Date.now());
    await admin.doc(`tenancies/${asha.id}`).update({ linkedUid: TENANT_UID });
    await admin.doc(`rentMonths/${asha.id}_${month}`).set({ tenancyId: asha.id, buildingId: cared, ownerId: owner, tenantUid: TENANT_UID, month, amount: 9000, status: "SENT", utr: "123456789012", sentAt: 5 });
    const waiting = await first<RentMonth[]>((onData, onError) => repo.observeRentToConfirm(scope(), onData, onError), (all) => all.length === 1);
    await repo.answerRent(waiting[0], true);
    expect(await read(`rentMonths/${asha.id}_${month}`)).toMatchObject({ status: "PAID", markedBy: ravi });
    expect((await read(`tenancies/${asha.id}`))?.paidBy[month]).toBe(ravi);
  });

  test("gives a tenant an invite code and sees the building's open ones", async () => {
    const bina = (await managed()).tenancies.find((t) => t.name === "Bina Shah")!;
    const invite = await repo.inviteTenant(bina);
    expect(invite).toMatchObject({ ownerId: owner, buildingId: cared, tenancyId: bina.id });
    const open = await first<Invite[]>((onData, onError) => repo.observeInvites(scope(), onData, onError), (all) => all.length === 1);
    expect(open[0].code).toBe(invite.code);
    await repo.deleteInvite(invite.code);
  });

  test("puts a room online with the owner's numbers", async () => {
    const room = (await managed()).units.find((u) => u.number === "102")!;
    await repo.makeToLet(room.id);
    const d = await managed((x) => x.listings.length === 1);
    expect(d.listings[0]).toMatchObject({ ownerId: owner, unitId: room.id, status: "ACTIVE" });
    expect(await read(`properties/${d.listings[0].id}/private/contact`)).toMatchObject({ ownerId: owner, phone: "+91 98765 43210" });
    await repo.stopToLet(room.id);
  });

  test("keeps the house info and the food menu", async () => {
    const b = await building();
    await repo.saveHouseInfo(b, { wifis: [{ floor: null, name: "LakeView", password: "guest1234" }], gateTime: "", rules: "", contacts: [] });
    expect(await read(`buildings/${cared}/private/house`)).toMatchObject({ ownerId: owner, wifiName: "LakeView" });
    // The most networks the rules take, each at its longest: a caretaker's write stays inside the rules' evaluation limit.
    const most = Array.from({ length: 10 }, (_, i) => ({ floor: i, name: `${i}`.padEnd(64, "n"), password: "p".repeat(64) }));
    await repo.saveHouseInfo(b, { wifis: most, gateTime: "", rules: "", contacts: [] });
    expect((await read(`buildings/${cared}/private/house`))?.wifis).toEqual(most);
    const menu = { MON: { LUNCH: { items: "Dal, rice", time: "1 pm" } } };
    await repo.saveFoodMenu(b, menu);
    expect((await read(`buildings/${cared}`))?.foodMenu).toEqual(menu);
  });

  test("posts and removes notices", async () => {
    const n = await tools.postNotice(await building(), "Water tank cleaning on Sunday", false, new Date(Date.now() + 3 * DAY_MS));
    const board = await first<BoardNotice[]>((onData, onError) => tools.observeBoard(scope(), onData, onError), (all) => all.length === 1);
    expect(board[0]).toMatchObject({ id: n.id, ownerId: owner, buildingId: cared });
    await tools.setNoticePinned(n, true);
    await tools.deleteNotice(n);
  });

  test("answers complaints about the room, and never sees one about a caretaker", async () => {
    const asha = (await managed()).tenancies.find((t) => t.name === "Asha Rao")!;
    const base = { ownerId: owner, buildingId: cared, unitId: asha.unitId, tenancyId: asha.id, raisedBy: TENANT_UID, photos: [], status: "OPEN", createdAt: 1, updatedAt: 1, resolvedAt: null, lastBy: "TENANT", lastEvent: "CREATED" };
    await admin.doc(`complaints/room-${run}`).set({ ...base, category: "PLUMBING", about: "ROOM", text: "Tap is leaking" });
    await admin.doc(`complaints/about-${run}`).set({ ...base, category: "OTHER", about: "CARETAKER", text: "He is rude" });
    const seen = await first<Complaint[]>((onData, onError) => tools.observeComplaints(scope(), onData, onError), (all) => all.length > 0);
    expect(seen.map((c) => c.id)).toEqual([`room-${run}`]);
    await tools.replyToComplaint(seen[0], "The plumber comes tomorrow.");
    await tools.setComplaintStatus(seen[0], "RESOLVED");
    expect(await read(`complaints/room-${run}`)).toMatchObject({ status: "RESOLVED", lastBy: "OWNER" });
    const hidden = { ...seen[0], id: `about-${run}`, aboutCaretaker: true };
    await expect(tools.replyToComplaint(hidden, "?")).rejects.toThrow(/refused/);
  });

  test("uses the premium tools while the owner's plan runs", async () => {
    const b = await building();
    const e = await tools.saveExpense(b, { unitId: null, category: "REPAIRS", amount: 1200, date: new Date(), note: "Tap" });
    expect(await read(`expenses/${e.id}`)).toMatchObject({ ownerId: owner, createdBy: ravi, updatedBy: ravi });
    expect(await first<Expense[]>((onData, onError) => tools.observeExpenses(scope(), onData, onError), (all) => all.length === 1)).toMatchObject([{ id: e.id }]);
    const s = await tools.saveStaff(b, { name: "Lakshmi", role: "COOK", phone: "", salary: 9000, joinedAt: new Date() });
    // Records of staff and inventory are the owner's to delete.
    await expect(tools.deleteStaff(s.id)).rejects.toThrow(/refused/);
    await tools.deleteExpense(e.id);
  });

  test("deletes a tenant document through the Worker, also one without a file", async () => {
    const asha = (await managed()).tenancies.find((t) => t.name === "Asha Rao")!;
    const d: TenantDoc = await tools.addTenantDoc(asha, await building(), { type: "ID_PROOF", idKind: "AADHAAR", idLast4: "1234", hasFile: false, note: "", consent: true }, null);
    expect(await read(`tenantDocs/${d.id}`)).toMatchObject({ ownerId: owner, addedBy: ravi });
    worker.doc_delete = () => ({});
    await tools.deleteTenantDoc(d);
    expect(calls.at(-1)).toEqual({ type: "doc_delete", payload: { id: d.id } });
    delete worker.doc_delete;
  });
});

describe("what stays the owner's", () => {
  test("the building itself: its details, its rooms' removal, the UPI ID, the price of a unit, its caretakers", async () => {
    const b = await building();
    await expect(repo.saveBuilding(input("Renamed"), "PG", b)).rejects.toThrow(/can't manage/);
    await expect(repo.saveBuilding(input("A new one"), "PG", null)).rejects.toThrow(/can't manage/);
    await expect(repo.deleteUnit((await managed()).units[0].id)).rejects.toThrow(/can't manage/);
    await expect(repo.deleteBuilding(cared)).rejects.toThrow(/can't manage/);
    await expect(repo.saveUpiId(cared, "ravi@okaxis")).rejects.toThrow(/can't manage/);
    await expect(repo.inviteCaretaker(b, "friend@example.com", null)).rejects.toThrow(/can't manage/);
    await expect(repo.removeCaretaker(b, "someone")).rejects.toThrow(/can't manage/);
    await expect(tools.setElectricityRate(b, "8.5")).rejects.toThrow(/refused/);
    expect((await read(`buildings/${cared}`))?.name).toBe("Lake View PG");
  });

  test("the owner's other buildings", async () => {
    const other = { ...(await building()), id: notCared };
    await expect(repo.addUnits(other, { floor: 1, numbers: ["502"], type: "PG_HOSTEL", size: "SHARING_2", rent: 7000, deposit: null })).rejects.toThrow(/refused/);
    // Read from the server: this test's local cache still holds what the owner loaded in beforeAll.
    await expect(repo.loadOwner(owner)).rejects.toThrow(/refused/);
  });
});

describe("an owner who also looks after someone else's building", () => {
  test("loads their own and the cared one together, and each list covers both", async () => {
    const both = await account("both", { role: "owner", ownerSettings: OWNER_SETTINGS, trialEndsAt: Date.now() + 30 * DAY_MS });
    await admin.doc(`buildings/${cared}`).update({ [`members.${both}`]: "caretaker", [`memberNames.${both}`]: "Sita" });
    await signInAs("both");
    const own = await repo.saveBuilding(input("Sita Residency"), "PG", null, { floors: [{ floor: 1, rooms: 1 }] });
    const mine = (await repo.loadOwner(both)).buildings[0];
    await repo.addUnits(mine, { floor: 1, numbers: ["A1"], type: "PG_HOSTEL", size: "SHARING_2", rent: 6000, deposit: null });
    const d = await first<OwnerData>((onData, onError) => repo.observeManaged(both, [{ id: cared, ownerId: owner }], onData, onError), (x) => x.units.length >= 3);
    expect(d.buildings.map((b) => b.id)).toEqual([own]); // the cared one comes from observeCaretaking
    expect(d.units.map((u) => u.number).sort()).toEqual(["101", "102", "A1"]);
    expect((await first<Caretaking>((onData, onError) => repo.observeCaretaking(both, onData, onError))).working.map((b) => b.id)).toEqual([cared]);

    const mixed: Scope = { owner: both, cared: [cared] };
    await tools.saveExpense(mine, { unitId: null, category: "WATER", amount: 300, date: new Date(), note: "own" });
    await tools.saveExpense(await building(), { unitId: null, category: "WATER", amount: 400, date: new Date(), note: "cared" });
    const expenses = await first<Expense[]>((onData, onError) => tools.observeExpenses(mixed, onData, onError), (all) => all.length === 2);
    expect(expenses.map((e) => `${e.note}:${e.ownerId === both ? "mine" : "theirs"}`).sort()).toEqual(["cared:theirs", "own:mine"]);
    await signInAs("ravi");
  });
});

describe("when the owner's plan lapses", () => {
  test("premium off: the premium tools refuse a caretaker, the free ones still work", async () => {
    await trialEnds(Date.now() - DAY_MS);
    const b = await building();
    await expect(tools.saveExpense(b, { unitId: null, category: "WATER", amount: 500, date: new Date(), note: "" })).rejects.toThrow(/plan it needs has ended/);
    await repo.saveHouseInfo(b, { wifis: [{ floor: null, name: "LakeView", password: "guest5678" }], gateTime: "", rules: "", contacts: [] });
    await trialEnds(Date.now() + 30 * DAY_MS);
  });

  test("team time over: the building is paused and nothing in it can be read or changed", async () => {
    const b = await building();
    await teamUntil(Date.now() - 1000);
    const c = await first<Caretaking>((onData, onError) => repo.observeCaretaking(ravi, onData, onError), (x) => x.paused.length === 1);
    expect(c.working).toEqual([]);
    expect(c.paused[0].name).toBe("Lake View PG");
    await expect(repo.addUnits(b, { floor: 1, numbers: ["103"], type: "PG_HOSTEL", size: "SHARING_2", rent: 8000, deposit: null })).rejects.toThrow(/refused/);
    await teamUntil(Date.now() + 30 * DAY_MS);
    expect((await first<Caretaking>((onData, onError) => repo.observeCaretaking(ravi, onData, onError), (x) => x.working.length === 1)).paused).toEqual([]);
  });

  test("a building moves to paused by itself when its team time passes", async () => {
    await teamUntil(Date.now() + 2500);
    const seen: Caretaking[] = [];
    const paused = await first<Caretaking>(
      (onData, onError) =>
        repo.observeCaretaking(
          ravi,
          (x) => {
            seen.push(x);
            onData(x);
          },
          onError,
        ),
      (x) => x.paused.length === 1,
    );
    expect(seen.some((x) => x.working.length === 1)).toBe(true);
    expect(paused.working).toEqual([]);
    await teamUntil(Date.now() + 30 * DAY_MS);
  });
});

describe("caretaker invites", () => {
  test("lists what the Worker found for the email, and nothing for a sign-in without one", async () => {
    worker.caretaker_invites = () => ({ invites: [{ buildingId: "b9", name: "Green Nest", area: "Kondapur", ownerName: "Meera" }, { name: "no id" }, "junk"] });
    expect(await repo.caretakerInvites()).toEqual({ invites: [{ buildingId: "b9", name: "Green Nest", area: "Kondapur", ownerName: "Meera" }], blockedAsTenant: false });
    // Someone living in a place as a tenant still sees their invites, marked as not acceptable.
    worker.caretaker_invites = () => ({ invites: [{ buildingId: "b9", name: "Green Nest", area: "Kondapur", ownerName: "Meera" }], blocked: "tenant" });
    expect(await repo.caretakerInvites()).toEqual({ invites: [{ buildingId: "b9", name: "Green Nest", area: "Kondapur", ownerName: "Meera" }], blockedAsTenant: true });
    worker.caretaker_invites = () => {
      throw new WorkerError(403, "no_email");
    };
    expect(await repo.caretakerInvites()).toEqual({ invites: [], blockedAsTenant: false });
    delete worker.caretaker_invites;
    await expect(repo.caretakerInvites()).rejects.toThrow(/Couldn't reach EasyStay/);
  });

  test("accepting asks the Worker, and its refusals are explained", async () => {
    worker.caretaker_accept = () => ({ buildingId: "b9" });
    await repo.acceptCaretaker("b9");
    expect(calls.at(-1)).toEqual({ type: "caretaker_accept", payload: { id: "b9" } });
    const refuse = (status: number, code: string) => {
      worker.caretaker_accept = () => {
        throw new WorkerError(status, code);
      };
    };
    refuse(404, "no_invite");
    await expect(repo.acceptCaretaker("b9")).rejects.toThrow(/no longer open/);
    refuse(409, "tenant_here");
    await expect(repo.acceptCaretaker("b9")).rejects.toThrow(/live here as a tenant/);
    refuse(409, "is_tenant");
    await expect(repo.acceptCaretaker("b9")).rejects.toThrow("You’re living in a place as a tenant on EasyStay, so you can’t also be a caretaker. You can accept once your stay ends.");
    refuse(409, "own_building");
    await expect(repo.acceptCaretaker("b9")).rejects.toThrow(/your own property/);
    delete worker.caretaker_accept;
    await expect(repo.acceptCaretaker("b9")).rejects.toThrow(/Couldn't reach EasyStay/);
  });
});

describe("a caretaker who stops looking after a place", () => {
  test("takes themselves off the building, also while it is paused, and touches nothing else", async () => {
    await teamUntil(Date.now() - 1000); // paused: the rules still let them leave
    await expect(updateDoc(doc(db, "buildings", cared), { name: "Mine now" })).rejects.toMatchObject({ code: "permission-denied" });
    await repo.leaveCaretaking(cared);
    const b = await read(`buildings/${cared}`);
    // Only their own entry goes: the other caretaker (added in a test above) stays.
    expect(Object.keys(b?.members ?? {})).not.toContain(ravi);
    expect(Object.keys(b?.memberNames ?? {})).not.toContain(ravi);
    expect(Object.values(b?.members ?? {})).toEqual(["caretaker"]);
    expect(b?.name).toBe("Lake View PG");
    expect(await first<Caretaking>((onData, onError) => repo.observeCaretaking(ravi, onData, onError), (x) => x.working.length + x.paused.length === 0)).toEqual({ working: [], paused: [] });
    // Already off it: the rules refuse, and the message says what to do.
    await expect(repo.leaveCaretaking(cared)).rejects.toThrow(/removed already/);
    // The Worker's part again, for the scenarios below.
    await admin.doc(`buildings/${cared}`).update({ members: { [ravi]: "caretaker" }, memberNames: { [ravi]: "Ravi" }, teamUntil: Date.now() + 30 * DAY_MS });
  });
});

describe("living in a place as a tenant", () => {
  test("is a tenancy linked to them with no move-out; a moved-out one doesn't count", async () => {
    const living = (ok: (v: boolean) => boolean) => first<boolean>((onData) => repo.observeLivingAsTenant(ravi, onData), ok);
    expect(await living(() => true)).toBe(false);
    // The Worker's part of linking Ravi to a stay in another owner's building (not one he looks after).
    const stay = admin.collection("tenancies").doc();
    await stay.set({ ownerId: owner, buildingId: notCared, unitId: "u-x", bed: "A", name: "Ravi", phone: "9876500000", rent: 7000, deposit: 0, joinedAt: Date.now() - DAY_MS, dueDay: 5, leftAt: null, linkedUid: ravi });
    expect(await living((v) => v)).toBe(true);
    await stay.update({ leftAt: Date.now() });
    expect(await living((v) => !v)).toBe(false);
    await stay.delete();
  });
});
