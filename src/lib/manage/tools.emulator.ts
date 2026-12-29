/**
 * The rest of the owner's tools against the Firebase emulators with the real firestore.rules
 * (`npm run test:rules`): property and tenant extras, complaints, the notice board, visits, and
 * the premium tools. The Admin SDK plays the Worker and the tenant's app (it skips the rules).
 */
import { initializeApp as initAdmin } from "firebase-admin/app";
import { FieldValue, getFirestore as adminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDocsFromServer, getFirestore, query, setDoc, where } from "firebase/firestore";
import { beforeAll, describe, expect, test } from "vitest";
import type { AwayPeriod, BoardNotice, Complaint, ComplaintMessage, MealSkip, Visit, WaitlistEntry } from "./community";
import { dayKeyOf } from "./community";
import type { RentMonth } from "./extras";
import { DAY_MS, INVITE_MS, type Invite, monthKey, previousMonth } from "./models";
import type { PlanRequest } from "./plans";
import type { Expense, InventoryItem, MeterReading, Staff, TenantDoc } from "./premium";
import { type Account, type BuildingInput, WorkerError, type WorkerEvent, createManageRepo, ownerScope } from "./repo";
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

const events: WorkerEvent[] = [];
const calls: { type: string; payload: Record<string, unknown> }[] = [];
/** The Worker's answers per call type; a call without one fails as the real Worker would offline. */
const worker: Record<string, (payload: Record<string, unknown>) => Record<string, unknown>> = {};
const deps = {
  db,
  uid: () => auth.currentUser?.uid ?? null,
  // Real time: the rules compare several timestamps with the server clock.
  now: () => Date.now(),
  event: (e: WorkerEvent) => void events.push(e),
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
async function account(name: string, role: string): Promise<string> {
  const { user } = await createUserWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);
  await admin.doc(`users/${user.uid}`).set({ name, role, ownerSettings: { contactNumber: "+91 98765 43210", whatsappNumber: null, contactMethod: "BOTH", visitSlots: ["10-12", "16-18"] } });
  return user.uid;
}
const signInAs = (name: string) => signInWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);
const read = async (path: string) => (await admin.doc(path).get()).data();
const load = () => repo.loadOwner(owner);
/** The first emission of a live query (the first that `ok` accepts: an earlier one can come from the local cache). */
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

const input: BuildingInput = {
  name: "Lake View PG",
  location: { city: "Hyderabad", state: "Telangana", locality: "Madhapur", houseNumber: "7", landmark: "", pinCode: "500081", latitude: 17.44, longitude: 78.39 },
  gender: "ANYONE",
  photoUrls: ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg"],
  furnishing: "SEMI",
  food: true,
  amenities: ["WIFI"],
  electricity: "METERED",
  description: "",
};

let owner: string;
let other: string;
let buildingId: string;
const TENANT_UID = `tenant-${run}`;
const building = async () => (await load()).buildings.find((b) => b.id === buildingId)!;
const tenancyOf = async (bed: string) => (await load()).tenancies.find((t) => t.bed === bed && t.leftAt === null)!;
const trial = (endsAt: number | null) => admin.doc(`users/${owner}`).update({ trialEndsAt: endsAt === null ? FieldValue.delete() : endsAt });

beforeAll(async () => {
  other = await account("other2", "owner");
  owner = await account("owner2", "owner");
  await signInAs("owner2");
  buildingId = await repo.saveBuilding(input, "PG", null, { floors: [{ floor: 1, rooms: 1 }] });
  await repo.addUnits(await building(), { floor: 1, numbers: ["101"], type: "PG_HOSTEL", size: "SHARING_3", rent: 9000, deposit: 6000 });
  const unit = (await load()).units[0];
  const joinedAt = Date.now() - 45 * DAY_MS;
  await repo.addTenant(unit.id, "A", { name: "Asha Rao", phone: "9876543210", rent: 9000, deposit: 6000, joinedAt, dueDay: 5 });
  await repo.addTenant(unit.id, "B", { name: "Bina Shah", phone: "9876543211", rent: 9000, deposit: 6000, joinedAt, dueDay: 5 });
  // The Worker links Asha's account when she redeems her invite.
  const asha = await tenancyOf("A");
  await admin.doc(`tenancies/${asha.id}`).update({ linkedUid: TENANT_UID });
  await admin.doc(`buildings/${buildingId}`).update({ tenantUids: [TENANT_UID] });
  await admin.doc(`users/${TENANT_UID}`).set({ name: "Asha Rao", activeTenancyId: asha.id });
});

describe("around the building", () => {
  test("house info is saved clean and read back", async () => {
    const b = await building();
    expect(await repo.houseInfo(b.id)).toEqual({ wifis: [], gateTime: "", rules: "", contacts: [] });
    await repo.saveHouseInfo(b, { wifis: [{ floor: null, name: " LakeView ", password: "guest1234" }], gateTime: "10:30 pm", rules: "No smoking", contacts: [{ label: "Warden", phone: "98765 43210" }] });
    expect(await read(`buildings/${b.id}/private/house`)).toEqual({ ownerId: owner, wifiName: "LakeView", wifiPassword: "guest1234", gateTime: "10:30 pm", rules: "No smoking", contacts: [{ label: "Warden", phone: "98765 43210" }] });
    expect((await repo.houseInfo(b.id)).wifis).toEqual([{ floor: null, name: "LakeView", password: "guest1234" }]);
    // Wi-Fi by floor: the first network stays in wifiName/wifiPassword for the app.
    const byFloor = [{ floor: 0, name: "LakeView-G", password: "ground123" }, { floor: 1, name: "LakeView-1", password: "first123" }];
    await repo.saveHouseInfo(b, { wifis: byFloor, gateTime: "", rules: "", contacts: [] });
    expect(await read(`buildings/${b.id}/private/house`)).toMatchObject({ wifiName: "LakeView-G", wifiPassword: "ground123", wifis: byFloor });
    expect((await repo.houseInfo(b.id)).wifis).toEqual(byFloor);
    await expect(repo.saveHouseInfo(b, { wifis: Array.from({ length: 11 }, (_, i) => ({ floor: i, name: `F${i}`, password: "" })), gateTime: "", rules: "", contacts: [] })).rejects.toThrow(/Wi-Fi/);
    await expect(repo.saveHouseInfo(b, { wifis: [], gateTime: "", rules: "", contacts: [{ label: "Warden", phone: "12" }] })).rejects.toThrow(/10 digits/);
    // Written straight past the form, the rules check every network, not just how many.
    const house = doc(db, "buildings", b.id, "private", "house");
    const write = (wifis: unknown[]) => setDoc(house, { ownerId: owner, wifiName: "", wifiPassword: "", wifis, gateTime: "", rules: "", contacts: [] });
    await expect(write([...byFloor, { floor: null, name: "x".repeat(65), password: "" }])).rejects.toMatchObject({ code: "permission-denied" });
    await expect(write([{ floor: 2, name: "ok", password: "ok", extra: true }])).rejects.toMatchObject({ code: "permission-denied" });
    await expect(write([{ floor: "2", name: "ok", password: "ok" }])).rejects.toMatchObject({ code: "permission-denied" });
    await expect(write(["not a network"])).rejects.toMatchObject({ code: "permission-denied" });
    await expect(write(Array.from({ length: 10 }, (_, i) => ({ floor: i, name: `F${i}`, password: "p" })))).resolves.toBeUndefined();
  });

  test("the UPI ID is set, checked and removed (removing twice is fine)", async () => {
    expect(await repo.upiId(buildingId)).toBeNull();
    await expect(repo.saveUpiId(buildingId, "not a upi id")).rejects.toThrow(/name@bank/);
    await repo.saveUpiId(buildingId, " asha@okaxis ");
    expect(await read(`buildings/${buildingId}/private/payment`)).toEqual({ ownerId: owner, upiId: "asha@okaxis" });
    expect(await repo.upiId(buildingId)).toBe("asha@okaxis");
    await repo.saveUpiId(buildingId, "");
    expect(await read(`buildings/${buildingId}/private/payment`)).toBeUndefined();
    await repo.saveUpiId(buildingId, "");
  });

  test("the weekly menu goes on the building and on its rooms' listings", async () => {
    const unit = (await load()).units[0];
    await repo.makeToLet(unit.id);
    const menu = { MON: { LUNCH: { items: "Dal, rice", time: "1 pm" } } };
    await repo.saveFoodMenu(await building(), menu);
    expect((await read(`buildings/${buildingId}`))?.foodMenu).toEqual(menu);
    const listingId = (await load()).units[0].listingId!;
    expect((await read(`properties/${listingId}`))?.foodMenu).toEqual(menu);
  });

  test("caretakers are invited by email while the plan allows a team, and removed at once", async () => {
    let b = await building();
    await expect(repo.inviteCaretaker(b, "not-an-email", `owner2-${run}@example.com`)).rejects.toThrow(/email/);
    await expect(repo.inviteCaretaker(b, `OWNER2-${run}@example.com`, `owner2-${run}@example.com`)).rejects.toThrow(/not your own/);
    await repo.inviteCaretaker(b, " Ravi@Example.com ", `owner2-${run}@example.com`);
    expect(await read(`buildings/${buildingId}`)).toMatchObject({ memberEmails: ["ravi@example.com"], ownerContact: { phone: "+91 98765 43210", whatsapp: null, method: "BOTH" } });
    b = await building();
    await repo.cancelCaretakerInvite(b, "ravi@example.com");
    expect((await read(`buildings/${buildingId}`))?.memberEmails).toEqual([]);

    // The Worker adds a caretaker who accepted; the owner removes them.
    await admin.doc(`buildings/${buildingId}`).update({ members: { "caretaker-1": "caretaker" }, memberNames: { "caretaker-1": "Ravi" } });
    b = await building();
    expect(b.caretakers).toEqual({ "caretaker-1": "Ravi" });
    await repo.removeCaretaker(b, "caretaker-1");
    expect((await read(`buildings/${buildingId}`))?.members).toEqual({});

    // Trial over and no Pro plan: no new invites.
    await trial(Date.now() - DAY_MS);
    await expect(repo.inviteCaretaker(await building(), "sita@example.com", null)).rejects.toThrow(/Pro/);
    await admin.doc(`users/${owner}`).update({ plan: { tier: "MULTI", activeUntil: Date.now() + DAY_MS } });
    await repo.inviteCaretaker(await building(), "sita@example.com", null);
    expect((await read(`buildings/${buildingId}`))?.memberEmails).toEqual(["sita@example.com"]);
    await admin.doc(`users/${owner}`).update({ plan: FieldValue.delete() });
    await trial(null);
  });

  test("the account's plan and numbers are read live", async () => {
    const a = await first<Account>((onData, onError) => repo.observeAccount(owner, onData, onError), (x) => x.entitlement.inTrial);
    expect(a.entitlement).toMatchObject({ inTrial: true, premiumOn: true });
    expect(a.settings).toMatchObject({ contact: { phone: "+91 98765 43210" }, visitSlots: ["10-12", "16-18"] });
  });
});

describe("tenants", () => {
  test("an invite code is made once per tenant and can be withdrawn", async () => {
    const bina = await tenancyOf("B");
    const invite = await repo.inviteTenant(bina);
    expect(invite.code).toMatch(/^\d{6}$/);
    expect(await read(`invites/${invite.code}`)).toEqual({ ownerId: owner, tenancyId: bina.id, buildingId, createdAt: invite.createdAt, expiresAt: invite.createdAt + INVITE_MS });
    expect(await repo.inviteTenant(bina, invite)).toBe(invite);
    const all = await first<Invite[]>((onData, onError) => repo.observeInvites(ownerScope(owner), onData, onError));
    expect(all.map((i) => i.code)).toEqual([invite.code]);
    await repo.deleteInvite(invite.code);
    expect(await read(`invites/${invite.code}`)).toBeUndefined();
    // Already on the app: no code.
    await expect(repo.inviteTenant(await tenancyOf("A"))).rejects.toThrow(/already on the app/);
  });

  test("reminders are sent by the Worker, whose reasons are explained, and can be paused", async () => {
    const asha = await tenancyOf("A");
    worker.remind = () => ({ sent: 1 });
    expect(await repo.remind(asha.id)).toEqual({ sent: 1, notLinked: 0, already: 0 });
    expect(calls.at(-1)).toEqual({ type: "remind", payload: { id: asha.id } });
    worker.remind_all = () => ({ sent: 2, notLinked: 1, already: 3 });
    expect(await repo.remind(null)).toEqual({ sent: 2, notLinked: 1, already: 3 });
    for (const [code, message] of [["already_reminded", /Already reminded/], ["nothing_due", /Nothing is due/], ["not_linked", /isn’t on the EasyStay app/]] as const) {
      worker.remind = () => {
        throw new WorkerError(409, code);
      };
      await expect(repo.remind(asha.id)).rejects.toThrow(message);
    }
    delete worker.remind;
    await expect(repo.remind(asha.id)).rejects.toThrow(/reach EasyStay/);

    const until = new Date(Date.now() + 5 * DAY_MS);
    await repo.pauseReminders(asha, " Salary on the 20th ", until);
    expect((await read(`tenancies/${asha.id}`))?.reminderPause).toEqual({ reason: "Salary on the 20th", until: new Date(until.getFullYear(), until.getMonth(), until.getDate()).getTime() });
    await expect(repo.pauseReminders(asha, "", new Date())).rejects.toThrow(/tomorrow/);
    await repo.resumeReminders(asha);
    expect((await read(`tenancies/${asha.id}`))?.reminderPause).toBeNull();
  });

  test("the deposit record keeps what was received, deducted and returned", async () => {
    const bina = await tenancyOf("B");
    const at = Date.now();
    await repo.setDeposit(bina, { receivedAt: at, deductions: [{ amount: 1000, reason: "Broken chair", at }], returned: null, returnedAt: null });
    expect((await tenancyOf("B")).depositRecord).toEqual({ receivedAt: at, deductions: [{ amount: 1000, reason: "Broken chair", at }], returned: null, returnedAt: null });
    await expect(repo.setDeposit(bina, { receivedAt: at, deductions: [{ amount: 1000, reason: "Broken chair", at }], returned: 5001, returnedAt: at })).rejects.toThrow(/can’t be more than the deposit/);
  });

  test("rent a tenant reported by UPI is answered Paid (recorded on the tenancy) or Not received", async () => {
    const asha = await tenancyOf("A");
    const month = monthKey(Date.now());
    const before = previousMonth(month);
    const report = (m: string, sentAt: number) => admin.doc(`rentMonths/${asha.id}_${m}`).set({ tenancyId: asha.id, buildingId, ownerId: owner, tenantUid: TENANT_UID, month: m, amount: 9000, status: "SENT", utr: "123456789012", sentAt });
    await report(month, 2);
    await report(before, 1);
    const waiting = await first<RentMonth[]>((onData, onError) => repo.observeRentToConfirm(ownerScope(owner), onData, onError));
    expect(waiting.map((r) => r.month)).toEqual([before, month]); // oldest report first

    events.length = 0;
    await repo.answerRent(waiting[0], false);
    expect(await read(`rentMonths/${asha.id}_${before}`)).toMatchObject({ status: "NOT_RECEIVED", markedBy: owner });
    expect((await read(`tenancies/${asha.id}`))?.payments ?? {}).toEqual({});
    await repo.answerRent(waiting[1], true);
    expect(await read(`rentMonths/${asha.id}_${month}`)).toMatchObject({ status: "PAID", markedBy: owner });
    const t = await read(`tenancies/${asha.id}`);
    expect(t).toMatchObject({ payments: { [month]: 9000 }, paidBy: { [month]: owner } });
    expect(t?.rentLog).toHaveLength(1);
    expect(events).toEqual([
      { type: "rent_marked", id: `${asha.id}_${before}` },
      { type: "rent_marked", id: `${asha.id}_${month}` },
    ]);
    // Answered once: the rules refuse a second answer.
    await expect(repo.answerRent(waiting[0], true)).rejects.toThrow(/refused/);
  });
});

describe("complaints and the notice board", () => {
  test("the owner replies in the thread and moves the complaint along; the tenant is told each time", async () => {
    const asha = await tenancyOf("A");
    // The tenant's app raises it.
    await admin.doc("complaints/c1").set({ ownerId: owner, buildingId, unitId: asha.unitId, tenancyId: asha.id, raisedBy: TENANT_UID, category: "PLUMBING", about: "ROOM", text: "Tap is leaking", photos: [], status: "OPEN", createdAt: 1, updatedAt: 1, resolvedAt: null, lastBy: "TENANT", lastEvent: "CREATED" });
    const [c] = await first<Complaint[]>((onData, onError) => tools.observeComplaints(ownerScope(owner), onData, onError));
    expect(c).toMatchObject({ id: "c1", category: "PLUMBING", status: "OPEN", lastByOwner: false });

    events.length = 0;
    await tools.replyToComplaint(c, " Plumber comes tomorrow ");
    expect(await read("complaints/c1")).toMatchObject({ lastBy: "OWNER", lastEvent: "REPLY", status: "OPEN" });
    const thread = await first<ComplaintMessage[]>((onData, onError) => tools.observeMessages("c1", onData, onError));
    expect(thread).toMatchObject([{ by: owner, fromOwner: true, text: "Plumber comes tomorrow" }]);
    await expect(tools.replyToComplaint(c, "  ")).rejects.toThrow(/reply/);

    await tools.setComplaintStatus(c, "IN_PROGRESS");
    expect(await read("complaints/c1")).toMatchObject({ status: "IN_PROGRESS", resolvedAt: null, lastEvent: "STATUS" });
    await tools.setComplaintStatus({ ...c, status: "IN_PROGRESS" }, "RESOLVED");
    const resolved = await read("complaints/c1");
    expect(resolved).toMatchObject({ status: "RESOLVED", lastBy: "OWNER" });
    expect(resolved?.resolvedAt).toBe(resolved?.updatedAt);
    expect(events).toEqual([{ type: "complaint", id: "c1" }, { type: "complaint", id: "c1" }, { type: "complaint", id: "c1" }]);
  });

  test("another owner can't read or answer it", async () => {
    await signInAs("other2");
    try {
      const c = { id: "c1", status: "RESOLVED" } as Complaint;
      await expect(tools.setComplaintStatus(c, "OPEN")).rejects.toThrow(/refused/);
      await expect(tools.replyToComplaint(c, "Hello")).rejects.toThrow(/refused/);
      // Asked of the server: the shared test client still holds the owner's results in its cache.
      await expect(getDocsFromServer(query(collection(db, "complaints"), where("ownerId", "==", owner)))).rejects.toMatchObject({ code: "permission-denied" });
    } finally {
      await signInAs("owner2");
    }
  });

  test("a notice is posted until a day, pinned and taken down", async () => {
    const b = await building();
    events.length = 0;
    const until = new Date(Date.now() + 3 * DAY_MS);
    const n = await tools.postNotice(b, " Water cut tomorrow 10–2 ", false, until);
    expect(await read(`notices/${n.id}`)).toEqual({ ownerId: owner, buildingId, text: "Water cut tomorrow 10–2", pinned: false, createdAt: n.createdAt, expiresAt: new Date(until.getFullYear(), until.getMonth(), until.getDate() + 1).getTime() - 1 });
    expect(events).toEqual([{ type: "notice", id: n.id }]);
    await tools.setNoticePinned(n, true);
    const board = await first<BoardNotice[]>((onData, onError) => tools.observeBoard(ownerScope(owner), onData, onError));
    expect(board).toMatchObject([{ id: n.id, pinned: true }]);
    await expect(tools.postNotice(b, "", false, until)).rejects.toThrow(/notice/);
    await expect(tools.postNotice(b, "Too far", false, new Date(Date.now() + 70 * DAY_MS))).rejects.toThrow(/60 days/);
    await tools.deleteNotice(n);
    expect(await read(`notices/${n.id}`)).toBeUndefined();
  });
});

describe("visits, the waitlist and who's away", () => {
  test("a visit request is accepted, moved to another of the listing's slots, or declined", async () => {
    const listingId = (await load()).units[0].listingId!;
    const tomorrow = new Date(Date.now() + DAY_MS);
    const date = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate()).getTime();
    const request = (seeker: string) => admin.doc(`visits/${listingId}_${seeker}`).set({ propertyId: listingId, ownerId: owner, seekerUid: seeker, seekerName: "Kiran", seekerPhone: "", propertyName: "Lake View PG · Room 101", date, slot: "10-12", note: "", status: "REQUESTED", createdAt: 1, updatedAt: 1, lastBy: "SEEKER" });
    await request("s1");
    await request("s2");
    const visits = await first<Visit[]>((onData, onError) => tools.observeVisits(owner, onData, onError));
    const [v1, v2] = [visits.find((v) => v.seekerUid === "s1")!, visits.find((v) => v.seekerUid === "s2")!];
    const slots = (await load()).listings[0].visitSlots;
    expect(slots).toEqual(["10-12", "16-18"]);

    events.length = 0;
    await tools.acceptVisit(v1);
    expect(await read(`visits/${v1.id}`)).toMatchObject({ status: "ACCEPTED", lastBy: "OWNER", date, slot: "10-12" });
    await expect(tools.acceptVisit({ ...v1, status: "ACCEPTED" })).rejects.toThrow(/already been answered/);

    const day = new Date(Date.now() + 2 * DAY_MS);
    await expect(tools.suggestVisit(v2, slots, day, "8-10")).rejects.toThrow(/visiting hours/); // not one of the listing's slots
    await tools.suggestVisit(v2, slots, day, "16-18");
    expect(await read(`visits/${v2.id}`)).toMatchObject({ status: "RESCHEDULED", slot: "16-18", date: new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime(), lastBy: "OWNER" });
    await tools.cancelVisit({ ...v2, status: "RESCHEDULED" });
    expect(await read(`visits/${v2.id}`)).toMatchObject({ status: "CANCELLED" });
    await expect(tools.cancelVisit({ ...v2, status: "CANCELLED" })).rejects.toThrow(/already over/);
    expect(events.map((e) => e.type)).toEqual(["visit", "visit", "visit"]);
  });

  test("the owner sees who is waiting, who is away and which meals are skipped", async () => {
    const asha = await tenancyOf("A");
    const listingId = (await load()).units[0].listingId!;
    const today = dayKeyOf(Date.now());
    await admin.doc(`waitlist/${listingId}_s1`).set({ propertyId: listingId, ownerId: owner, uid: "s1", name: "Kiran", joinedAt: 1, expiresAt: Date.now() + DAY_MS });
    await admin.doc("away/a1").set({ tenancyId: asha.id, buildingId, ownerId: owner, tenantUid: TENANT_UID, from: today, to: today + 1, note: "Home", createdAt: 1, expiresAt: Date.now() + 30 * DAY_MS });
    await admin.doc(`mealSkips/${asha.id}_${today}`).set({ tenancyId: asha.id, buildingId, ownerId: owner, tenantUid: TENANT_UID, day: today, meals: ["DINNER"], expiresAt: Date.now() + 30 * DAY_MS });
    expect(await first<WaitlistEntry[]>((onData, onError) => tools.observeWaitlist(owner, onData, onError))).toMatchObject([{ propertyId: listingId, name: "Kiran" }]);
    expect(await first<AwayPeriod[]>((onData, onError) => tools.observeAway(buildingId, onData, onError))).toMatchObject([{ id: "a1", from: today, note: "Home" }]);
    expect(await first<MealSkip[]>((onData, onError) => tools.observeMealSkips(buildingId, today, onData, onError))).toMatchObject([{ tenancyId: asha.id, meals: ["DINNER"] }]);
  });
});

describe("premium tools", () => {
  test("expenses are added, changed and deleted", async () => {
    const b = await building();
    const e = await tools.saveExpense(b, { unitId: null, category: "REPAIRS", amount: 1200, date: new Date(), note: " Tap " });
    expect(await read(`expenses/${e.id}`)).toMatchObject({ ownerId: owner, buildingId, unitId: null, category: "REPAIRS", amount: 1200, note: "Tap", createdBy: owner, updatedBy: owner });
    await tools.saveExpense(b, { unitId: null, category: "WATER", amount: 900, date: new Date(Date.now() - DAY_MS), note: "" }, e);
    expect(await read(`expenses/${e.id}`)).toMatchObject({ category: "WATER", amount: 900, createdAt: e.createdAt });
    await expect(tools.saveExpense(b, { unitId: null, category: "WATER", amount: 0, date: new Date(), note: "" })).rejects.toThrow(/amount/);
    await expect(tools.saveExpense(b, { unitId: null, category: "WATER", amount: 5, date: new Date(Date.now() + 2 * DAY_MS), note: "" })).rejects.toThrow(/future/);
    expect(await first<Expense[]>((onData, onError) => tools.observeExpenses(ownerScope(owner), onData, onError))).toHaveLength(1);
    await tools.deleteExpense(e.id);
    expect(await read(`expenses/${e.id}`)).toBeUndefined();
  });

  test("a meter reading is split between the room's tenants and added to their rent", async () => {
    let b = await building();
    const unit = (await load()).units[0];
    const month = previousMonth(monthKey(Date.now()));
    const tenancies = (await load()).tenancies;
    await expect(tools.saveMeterReading(b, unit.id, month, { previous: 100, reading: 181, tenancies })).rejects.toThrow(/price per unit/);
    await expect(tools.setElectricityRate(b, "0")).rejects.toThrow(/price of one unit/);
    await tools.setElectricityRate(b, "8.5");
    b = await building();
    expect(b.electricityRate).toBe(850);

    const [asha, bina] = [await tenancyOf("A"), await tenancyOf("B")];
    const r = await tools.saveMeterReading(b, unit.id, month, { previous: 100, reading: 181, tenancies });
    // 81 units × ₹8.50 = ₹688.50 → ₹689. They joined the same day, so either may carry the odd rupee.
    expect(Object.keys(r.shares).sort()).toEqual([asha.id, bina.id].sort());
    expect(Object.values(r.shares).sort()).toEqual([344, 345]);
    expect(await read(`meterReadings/${unit.id}_${month}`)).toMatchObject({ ownerId: owner, previous: 100, reading: 181, rate: 850, updatedBy: owner, photo: null });
    expect((await read(`tenancies/${asha.id}`))?.electricity).toEqual({ [month]: r.shares[asha.id] });

    // Corrected within 24 hours: the first save's time stays.
    const fixed = await tools.saveMeterReading(b, unit.id, month, { previous: 100, reading: 180, tenancies, existing: r });
    expect(fixed.createdAt).toBe(r.createdAt);
    expect((await read(`tenancies/${bina.id}`))?.electricity).toEqual({ [month]: 340 });
    await expect(tools.saveMeterReading(b, unit.id, month, { previous: 100, reading: 90, tenancies, existing: fixed })).rejects.toThrow(/Check the reading/);

    // This month carries on from it; then last month's is locked (the rules check it too).
    const next = monthKey(Date.now());
    await expect(tools.saveMeterReading(b, unit.id, next, { previous: 150, reading: 260, tenancies, before: fixed })).rejects.toThrow(/Check the reading/);
    await tools.saveMeterReading(b, unit.id, next, { previous: 180, reading: 260, tenancies, before: fixed });
    await expect(tools.saveMeterReading(b, unit.id, month, { previous: 100, reading: 185, tenancies, existing: fixed, after: {} as MeterReading })).rejects.toThrow(/locked/);
    await expect(setDoc(doc(db, "meterReadings", `${unit.id}_${month}`), { ownerId: owner, buildingId, unitId: unit.id, month, previous: 100, reading: 185, rate: 850, shares: {}, updatedBy: owner, at: Date.now(), photo: null, createdAt: fixed.createdAt })).rejects.toMatchObject({ code: "permission-denied" });
    expect(await first<MeterReading[]>((onData, onError) => tools.observeMeterReadings(ownerScope(owner), onData, onError))).toHaveLength(2);
  });

  test("staff: salary, an advance recovered from the next payment, and both go to expenses", async () => {
    const b = await building();
    const month = monthKey(Date.now());
    let s = await tools.saveStaff(b, { name: " Ravi ", role: "COOK", phone: "", salary: 12000, joinedAt: new Date(Date.now() - 40 * DAY_MS) });
    expect(await read(`staff/${s.id}`)).toMatchObject({ name: "Ravi", role: "COOK", salary: 12000, leftAt: null, advances: [], paid: {}, createdBy: owner, updatedBy: owner });
    await expect(tools.saveStaff(b, { name: "", role: "COOK", phone: "", salary: 1, joinedAt: new Date() })).rejects.toThrow(/name/);
    // Pay and unpay are transactions: they go to the server, not through this device's copy, so the
    // list is read until it shows the change (in the dashboard the open listener brings it).
    const staff = async (until: (x: Staff) => boolean = () => true) =>
      (await first<Staff[]>((onData, onError) => tools.observeStaff(ownerScope(owner), onData, onError), (all) => all.some((x) => x.id === s.id && until(x)))).find((x) => x.id === s.id)!;

    await tools.addAdvance(s, 5000, "Festival");
    s = await staff();
    expect(s.advances).toMatchObject([{ amount: 5000, note: "Festival" }]);
    await tools.paySalary(s, month);
    s = await staff((x) => !!x.paid[month]);
    expect(s.paid[month]).toMatchObject({ amount: 7000, recovered: 5000 });
    expect(await read(`expenses/staff_${s.id}_${month}`)).toMatchObject({ category: "SALARIES", amount: 7000, buildingId });
    await tools.unpaySalary(s, month);
    s = await staff((x) => !x.paid[month]);
    expect(s.paid).toEqual({});
    expect(await read(`expenses/staff_${s.id}_${month}`)).toBeUndefined();

    await tools.setStaffLeft(s, new Date());
    expect((await staff()).leftAt).not.toBeNull();
    await tools.deleteStaff(s.id);
    expect(await read(`staff/${s.id}`)).toBeUndefined();
    // The advance stays in expenses.
    expect((await first<Expense[]>((onData, onError) => tools.observeExpenses(ownerScope(owner), onData, onError))).map((e) => e.note)).toEqual(["Ravi · advance"]);
  });

  test("inventory: a serviced item moves its next service and can add the cost to expenses", async () => {
    const b = await building();
    const unit = (await load()).units[0];
    const i = await tools.saveItem(b, { unitId: unit.id, kind: "AC", name: "Voltas 1.5 ton", count: 1, serviceEveryDays: 90, lastServiceAt: null });
    expect(await read(`inventory/${i.id}`)).toMatchObject({ kind: "AC", count: 1, serviceEveryDays: 90, lastServiceAt: null, nextServiceAt: i.createdAt + 90 * DAY_MS });
    await expect(tools.saveItem(b, { unitId: null, kind: "AC", name: "", count: 0, serviceEveryDays: 90, lastServiceAt: null })).rejects.toThrow(/count/);
    // The Worker's reminder marker survives a save.
    await admin.doc(`inventory/${i.id}`).update({ remindedFor: 123 });
    await tools.markServiced(i, 800, "AC");
    const saved = await read(`inventory/${i.id}`);
    expect(saved).toMatchObject({ remindedFor: 123 });
    expect(saved?.nextServiceAt).toBe(saved?.lastServiceAt + 90 * DAY_MS);
    const all = await first<InventoryItem[]>((onData, onError) => tools.observeInventory(ownerScope(owner), onData, onError));
    expect(all).toHaveLength(1);
    expect((await first<Expense[]>((onData, onError) => tools.observeExpenses(ownerScope(owner), onData, onError))).map((e) => `${e.category} ${e.amount} ${e.note}`).sort()).toEqual(["MAINTENANCE 800 AC service", "SALARIES 5000 Ravi · advance"]);
    await tools.deleteItem(i.id);
  });

  test("tenant documents: Aadhaar keeps 4 digits, other papers a private file; deleting a file goes through the Worker", async () => {
    const b = await building();
    const asha = await tenancyOf("A");
    const aadhaar = await tools.addTenantDoc(asha, b, { type: "ID_PROOF", idKind: "AADHAAR", idLast4: "1234", hasFile: false, note: "", consent: true }, null);
    expect(await read(`tenantDocs/${aadhaar.id}`)).toEqual({ ownerId: owner, buildingId, tenancyId: asha.id, type: "ID_PROOF", idKind: "AADHAAR", idLast4: "1234", fileKey: null, note: "", consent: true, addedBy: owner, createdAt: aadhaar.createdAt });
    await expect(tools.addTenantDoc(asha, b, { type: "ID_PROOF", idKind: "AADHAAR", idLast4: "1234", hasFile: false, note: "", consent: false }, null)).rejects.toThrow(/consent/);
    await expect(tools.addTenantDoc(asha, b, { type: "ID_PROOF", idKind: "PAN", idLast4: "", hasFile: false, note: "", consent: true }, null)).rejects.toThrow(/picture/);

    const key = `docs/${owner}/3f2b8c1e-aaaa-bbbb-cccc-1234567890ab.jpg`;
    const pan = await tools.addTenantDoc(asha, b, { type: "ID_PROOF", idKind: "PAN", idLast4: "", hasFile: true, note: "PAN card", consent: true }, key);
    expect(await read(`tenantDocs/${pan.id}`)).toMatchObject({ idKind: "PAN", fileKey: key, idLast4: null });
    // A file in someone else's folder is refused by the rules.
    await expect(tools.addTenantDoc(asha, b, { type: "AGREEMENT", idKind: null, idLast4: "", hasFile: true, note: "", consent: true }, `docs/${other}/x.jpg`)).rejects.toThrow(/refused/);
    expect(await first<TenantDoc[]>((onData, onError) => tools.observeTenantDocs(ownerScope(owner), onData, onError))).toHaveLength(2);

    await tools.deleteTenantDoc(aadhaar);
    expect(await read(`tenantDocs/${aadhaar.id}`)).toBeUndefined();
    calls.length = 0;
    worker.doc_delete = () => ({});
    await tools.deleteTenantDoc(pan);
    expect(calls).toEqual([{ type: "doc_delete", payload: { id: pan.id } }]);
  });

  test("once the trial is over without a plan the tools lock: nothing is added, but the owner can still delete", async () => {
    const b = await building();
    const e = await tools.saveExpense(b, { unitId: null, category: "INTERNET", amount: 700, date: new Date(), note: "" });
    await trial(Date.now() - DAY_MS);
    await expect(tools.saveExpense(b, { unitId: null, category: "WATER", amount: 5, date: new Date(), note: "" })).rejects.toThrow(/paid plan/);
    await expect(tools.saveStaff(b, { name: "Sita", role: "CLEANER", phone: "", salary: 5000, joinedAt: new Date() })).rejects.toThrow(/paid plan/);
    await expect(tools.setElectricityRate(b, "9")).rejects.toThrow(/paid plan/);
    // The rules say the same to a client that skips the check.
    await expect(setDoc(doc(db, "expenses", "sneaky"), { ownerId: owner, buildingId, unitId: null, category: "WATER", amount: 5, date: Date.now(), note: "", createdBy: owner, createdAt: Date.now(), updatedBy: owner })).rejects.toMatchObject({ code: "permission-denied" });
    await tools.deleteExpense(e.id);
    expect(await read(`expenses/${e.id}`)).toBeUndefined();
    // Free tools keep working.
    await tools.postNotice(b, "Still here", false, new Date());
    await admin.doc(`users/${owner}`).update({ plan: { tier: "PREMIUM", activeUntil: Date.now() + DAY_MS } });
    await tools.saveExpense(b, { unitId: null, category: "WATER", amount: 5, date: new Date(), note: "" });
    await trial(null);
  });
});

describe("requests the Worker carries out", () => {
  test("a plan is asked for through the Worker, shown while waiting and can be withdrawn", async () => {
    worker.plan_request = () => ({});
    calls.length = 0;
    await repo.requestPlan("MULTI");
    expect(calls).toEqual([{ type: "plan_request", payload: { tier: "MULTI" } }]);
    await admin.doc(`planRequests/${owner}`).set({ uid: owner, tier: "MULTI", name: "owner2", phone: "", createdAt: 5, before: 0 });
    expect(await first<PlanRequest | null>((onData) => repo.observePlanRequest(owner, onData), (r) => r !== null)).toEqual({ tier: "MULTI", createdAt: 5 });
    await repo.withdrawPlanRequest();
    expect(await read(`planRequests/${owner}`)).toBeUndefined();
    worker.plan_request = () => {
      throw new WorkerError(403, "not_owner");
    };
    await expect(repo.requestPlan("PREMIUM")).rejects.toThrow(/can't manage/);
  });

  test("stay photos and featuring pass the Worker's reasons on", async () => {
    const asha = await tenancyOf("A");
    worker.stay_photo = () => ({ photos: 1 });
    calls.length = 0;
    await tools.stayPhoto(asha.id, "IN", "https://files/stays/x/1.jpg");
    await tools.stayPhoto(asha.id, "OUT", "https://files/stays/x/1.jpg", true);
    expect(calls.map((c) => c.payload)).toEqual([
      { id: asha.id, stage: "IN", url: "https://files/stays/x/1.jpg" },
      { id: asha.id, stage: "OUT", url: "https://files/stays/x/1.jpg", remove: true },
    ]);
    worker.stay_photo = () => {
      throw new WorkerError(409, "too_many");
    };
    await expect(tools.stayPhoto(asha.id, "IN", "u")).rejects.toThrow(/Up to 10 photos/);

    worker.feature = () => ({ featuredUntil: 99 });
    expect(await tools.featureListing("p1")).toBe(99);
    for (const [code, message] of [["premium_required", /paid plan/], ["not_live", /online/], ["one_at_a_time", /One listing/]] as const) {
      worker.feature = () => {
        throw new WorkerError(409, code);
      };
      await expect(tools.featureListing("p1")).rejects.toThrow(message);
    }
  });
});
