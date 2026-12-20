/**
 * My Stay against the Firebase emulators with the real firestore.rules (`npm run test:rules`):
 * what a linked tenant reads, the owner's "Not received" reason and food photos reaching them,
 * their complaints, the notice board and their notifications. The Admin SDK plays the Worker
 * (it links the account and writes the inbox, which the rules refuse to everyone else).
 */
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, updateDoc } from "firebase/firestore";
import { beforeAll, describe, expect, test } from "vitest";
import type { BoardNotice, Complaint, ComplaintMessage } from "@/lib/manage/community";
import type { RentMonth } from "@/lib/manage/extras";
import { DAY_MS, monthKey } from "@/lib/manage/models";
import { type BuildingInput, WorkerError, type WorkerEvent, createManageRepo, ownerScope } from "@/lib/manage/repo";
import { createToolsRepo } from "@/lib/manage/repo-tools";
import { foodDayKey } from "./food";
import { createStayRepo } from "./repo";
import { type InboxNotice, type MyStay, StayError, nextToPay, rentStateOf } from "./stay";

const PROJECT = "demo-easystay";
const [fsHost, fsPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

const app = initializeApp({ projectId: PROJECT, apiKey: "fake-api-key" }, "stay");
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, fsHost, Number(fsPort));
const admin = adminFirestore(initAdmin({ projectId: PROJECT }, "stay-admin"));

const events: (WorkerEvent | { type: "complaint"; id: string })[] = [];
const calls: { type: string; payload: Record<string, unknown> }[] = [];
/** The Worker's answers per call type; a call without one fails as the real Worker would offline. */
const worker: Record<string, (payload: Record<string, unknown>) => Record<string, unknown>> = {};
const deps = {
  db,
  uid: () => auth.currentUser?.uid ?? null,
  // Real time: the rules compare several timestamps with the server clock.
  now: () => Date.now(),
  event: (e: WorkerEvent | { type: "complaint"; id: string }) => void events.push(e),
  call: async (type: string, payload: Record<string, unknown> = {}) => {
    calls.push({ type, payload });
    const answer = worker[type];
    if (!answer) throw new WorkerError(0, "offline");
    return answer(payload);
  },
};
const manage = createManageRepo(deps);
const tools = createToolsRepo(deps);
const stays = createStayRepo(deps);

const run = Date.now();
const PASSWORD = "correct horse battery";
async function account(name: string, role: string): Promise<string> {
  const { user } = await createUserWithEmailAndPassword(auth, `stay-${name}-${run}@example.com`, PASSWORD);
  await admin.doc(`users/${user.uid}`).set({ name, role, ownerSettings: { contactNumber: "+91 98765 43210", whatsappNumber: null, contactMethod: "BOTH", visitSlots: ["10-12"] } });
  return user.uid;
}
const signInAs = (name: string) => signInWithEmailAndPassword(auth, `stay-${name}-${run}@example.com`, PASSWORD);
const read = async (path: string) => (await admin.doc(path).get()).data();
/** The rules said no (the emulator words it in several ways, the code is the same). */
const DENIED = { code: "permission-denied" };
/** The first emission that `ok` accepts (an earlier one can come from the local cache, or before a write landed). */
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
const myStay = (ok: (s: MyStay) => boolean = () => true) => first<MyStay | null>((onData) => stays.observeStay(tenant, onData), (s) => s !== null && ok(s)) as Promise<MyStay>;

const input: BuildingInput = {
  name: "Sunrise PG",
  location: { city: "Hyderabad", state: "Telangana", locality: "Kondapur (Hitech City side)", houseNumber: "7", landmark: "", pinCode: "500084", latitude: 17.46, longitude: 78.36 },
  gender: "ANYONE",
  photoUrls: ["https://x/1.jpg", "https://x/2.jpg", "https://x/3.jpg"],
  furnishing: "SEMI",
  food: true,
  amenities: ["WIFI"],
  electricity: "METERED",
  description: "",
};

let owner: string;
let tenant: string;
let stranger: string;
let buildingId: string;
let tenancyId: string;
const month = monthKey(Date.now());
const loadOwner = () => manage.loadOwner(owner);
const building = async () => (await loadOwner()).buildings.find((b) => b.id === buildingId)!;

beforeAll(async () => {
  stranger = await account("stranger", "seeker");
  tenant = await account("asha", "seeker");
  owner = await account("owner", "owner");
  await signInAs("owner");
  buildingId = await manage.saveBuilding(input, "PG", null, { floors: [{ floor: 1, rooms: 1 }] });
  await manage.addUnits(await building(), { floor: 1, numbers: ["101"], type: "PG_HOSTEL", size: "SHARING_2", rent: 9000, deposit: 6000 });
  const unit = (await loadOwner()).units[0];
  await manage.addTenant(unit.id, "A", { name: "Asha Rao", phone: "9876543210", rent: 9000, deposit: 6000, joinedAt: Date.now() - 10 * DAY_MS, dueDay: 5 });
  await manage.saveUpiId(buildingId, "owner@okaxis");
  await manage.saveHouseInfo(await building(), { wifis: [{ floor: null, name: "Sunrise", password: "guest1234" }, { floor: 1, name: "Sunrise-1", password: "first1234" }], gateTime: "10:30 PM", rules: "No smoking", contacts: [{ label: "Warden", phone: "98765 43210" }] });
  tenancyId = (await loadOwner()).tenancies[0].id;
  // The Worker's part of redeeming the invite: the link on the tenancy, the building and the account.
  await admin.doc(`tenancies/${tenancyId}`).update({ linkedUid: tenant });
  await admin.doc(`buildings/${buildingId}`).update({ tenantUids: [tenant] });
  await admin.doc(`users/${tenant}`).update({ activeTenancyId: tenancyId, stayOwner: { name: "Ravi Kumar", phone: "+919876500000" } });
});

describe("what a linked tenant sees", () => {
  test("the place, the room, the rent, the owner, the UPI ID and the house info", async () => {
    await signInAs("asha");
    const s = await myStay((x) => x.house.wifis.length > 0);
    expect(s).toMatchObject({
      placeName: "Sunrise PG",
      area: "Kondapur",
      spaceName: "Room 101 · Bed A",
      floor: 1,
      ownerName: "Ravi Kumar",
      ownerPhone: "+919876500000",
      upiId: "owner@okaxis",
      servesFood: true,
      hasCaretaker: false,
      house: { wifis: [{ floor: null, name: "Sunrise", password: "guest1234" }, { floor: 1, name: "Sunrise-1", password: "first1234" }], gateTime: "10:30 PM", rules: "No smoking", contacts: [{ label: "Warden", phone: "98765 43210" }] },
    });
    expect(s.tenancy).toMatchObject({ id: tenancyId, rent: 9000, deposit: 6000, linkedUid: tenant, leftAt: null });
    expect(nextToPay(s, Date.now())).toBe(month);
  });

  test("someone who isn't linked has no stay, and can't read this one", async () => {
    await signInAs("stranger");
    expect(await first<MyStay | null>((onData) => stays.observeStay(stranger, onData))).toBeNull();
    await expect(getDoc(doc(db, "tenancies", tenancyId))).rejects.toMatchObject(DENIED);
    await expect(getDoc(doc(db, "buildings", buildingId, "private", "payment"))).rejects.toMatchObject(DENIED);
    await expect(getDoc(doc(db, "buildings", buildingId, "private", "house"))).rejects.toMatchObject(DENIED);
  });

  test("the invite code and I've paid go to the Worker, and its refusals become words", async () => {
    await signInAs("asha");
    worker.invite_check = () => ({ placeName: "Green Nest", area: "Madhapur", spaceName: "Room 2", rent: 7000, deposit: 0, joinedAt: 5, ownerName: "Meera" });
    expect(await stays.checkInvite("123456")).toEqual({ code: "123456", placeName: "Green Nest", area: "Madhapur", spaceName: "Room 2", rent: 7000, deposit: 0, joinedAt: 5, ownerName: "Meera" });
    expect(calls.at(-1)).toEqual({ type: "invite_check", payload: { id: "123456" } });
    await expect(stays.checkInvite("12345")).rejects.toThrow(/doesn't match any invite/);
    worker.invite_redeem = () => {
      throw new WorkerError(409, "already_linked");
    };
    await expect(stays.acceptInvite("123456")).rejects.toThrow(/already linked to a stay/);
    // A caretaker of any place (also one paused for now) can't link a stay as a tenant.
    worker.invite_check = () => {
      throw new WorkerError(409, "is_caretaker");
    };
    await expect(stays.checkInvite("123456")).rejects.toThrow("You look after a place for its owner as a caretaker, so you can’t also join a stay as a tenant. Ask the owner who added you to remove you first.");
    worker.invite_redeem = () => {
      throw new WorkerError(409, "is_caretaker");
    };
    await expect(stays.acceptInvite("123456")).rejects.toMatchObject({ kind: "isCaretaker" });
    worker.invite_redeem = () => {
      throw new WorkerError(409, "caretaker_here");
    };
    await expect(stays.acceptInvite("123456")).rejects.toMatchObject({ kind: "caretakerHere" });

    worker.rent_sent = () => ({});
    await stays.reportPaid(tenancyId, month, { utr: " 123456789012 ", proof: null });
    expect(calls.at(-1)).toEqual({ type: "rent_sent", payload: { id: `${tenancyId}_${month}`, utr: "123456789012" } });
    await stays.reportPaid(tenancyId, month, { proof: "https://files.example/payments/shot.jpg" });
    expect(calls.at(-1)).toEqual({ type: "rent_sent", payload: { id: `${tenancyId}_${month}`, proof: "https://files.example/payments/shot.jpg" } });
    const sent = calls.length;
    await expect(stays.reportPaid(tenancyId, month, {})).rejects.toBeInstanceOf(StayError);
    await expect(stays.reportPaid(tenancyId, month, { utr: "12345" })).rejects.toThrow(/12-digit UTR/);
    expect(calls).toHaveLength(sent); // never reached the Worker
    worker.rent_sent = () => {
      throw new WorkerError(409, "utr_used");
    };
    await expect(stays.reportPaid(tenancyId, month, { utr: "123456789012" })).rejects.toThrow(/already used/);

    worker.stay_notice = () => ({});
    await stays.giveNotice(tenancyId, 1_800_000_000_000);
    expect(calls.at(-1)).toEqual({ type: "stay_notice", payload: { id: tenancyId, date: "1800000000000" } });
    for (const type of ["invite_check", "invite_redeem", "rent_sent", "stay_notice"]) delete worker[type];
    await expect(stays.withdrawNotice(tenancyId)).rejects.toThrow(/Couldn't reach EasyStay/);
  });
});

describe("the owner's answer to I've paid", () => {
  const waiting = () => first<RentMonth[]>((onData, onError) => manage.observeRentToConfirm(ownerScope(owner), onData, onError), (all) => all.length > 0);
  // The Worker's part of "I've paid".
  const report = () => admin.doc(`rentMonths/${tenancyId}_${month}`).set({ tenancyId, buildingId, ownerId: owner, tenantUid: tenant, month, amount: 9000, status: "SENT", utr: "123456789012", sentAt: Date.now() });

  test("Not received with a reason: the tenant reads the reason and can send it again", async () => {
    await report();
    await signInAs("asha");
    expect(rentStateOf(await myStay((s) => s.rentMonths[month] !== undefined), month)).toBe("sent");
    expect(nextToPay(await myStay((s) => s.rentMonths[month] !== undefined), Date.now())).toBeNull(); // waiting for the owner

    await signInAs("owner");
    const [rent] = await waiting();
    await expect(manage.answerRent(rent, false, "x".repeat(201))).rejects.toThrow(/200 characters/);
    await manage.answerRent(rent, false, "  No such UTR in my bank statement  ");
    expect((await read(`tenancies/${tenancyId}`))?.payNotes).toMatchObject({ [month]: { text: "No such UTR in my bank statement", by: owner } });

    await signInAs("asha");
    const s = await myStay((x) => x.rentMonths[month]?.status === "NOT_RECEIVED" && x.tenancy.payNotes[month] !== undefined);
    expect(rentStateOf(s, month)).toBe("notReceived");
    expect(s.tenancy.payNotes[month].text).toBe("No such UTR in my bank statement");
    expect(nextToPay(s, Date.now())).toBe(month);
    // The tenant can't write the note, the payment or the report themselves.
    await expect(updateDoc(doc(db, "tenancies", tenancyId), { [`payNotes.${month}`]: { text: "paid!", by: tenant, at: 1 } })).rejects.toMatchObject(DENIED);
    await expect(updateDoc(doc(db, "tenancies", tenancyId), { [`payments.${month}`]: 9000 })).rejects.toMatchObject(DENIED);
    await expect(updateDoc(doc(db, "rentMonths", `${tenancyId}_${month}`), { status: "PAID", markedBy: tenant, markedAt: 1 })).rejects.toMatchObject(DENIED);
  });

  test("Received: the month is paid, the earlier reason is gone, and the history says who marked it", async () => {
    await report(); // sent again
    await signInAs("owner");
    const [rent] = await waiting();
    await manage.answerRent(rent, true);
    const t = await read(`tenancies/${tenancyId}`);
    expect(t?.payments).toEqual({ [month]: 9000 });
    expect(t?.payNotes ?? {}).toEqual({});

    await signInAs("asha");
    const s = await myStay((x) => x.tenancy.payments[month] !== undefined);
    expect(rentStateOf(s, month)).toBe("paid");
    expect(s.tenancy.payNotes).toEqual({});
    expect(s.tenancy.rentLog).toMatchObject([{ month, paid: true, amount: 9000, by: owner }]);
    expect(nextToPay(s, Date.now())).toBeNull();
  });
});

describe("food photos", () => {
  test("the owner's photo of today's meal reaches the tenant; the tenant can't add one", async () => {
    const day = foodDayKey(Date.now());
    await signInAs("owner");
    await manage.saveFoodPhotos(await building(), { [day]: { LUNCH: "https://files.example/properties/lunch.jpg" } });
    await signInAs("asha");
    const s = await myStay((x) => Object.keys(x.foodPhotos).length > 0);
    expect(s.foodPhotos).toEqual({ [day]: { LUNCH: "https://files.example/properties/lunch.jpg" } });
    await expect(updateDoc(doc(db, "buildings", buildingId), { foodPhotos: {} })).rejects.toMatchObject(DENIED);
  });
});

describe("the tenant's complaints", () => {
  const mine = (ok: (all: Complaint[]) => boolean = () => true) => first<Complaint[]>((onData, onError) => stays.observeMyComplaints(tenant, onData, onError), ok);
  let id: string;

  test("raised about the room, with photos; never about a caretaker where there is none", async () => {
    await signInAs("asha");
    const s = await myStay();
    events.length = 0;
    id = await stays.raiseComplaint(s, { category: "PLUMBING", text: "  The bathroom tap is leaking  ", photos: ["https://files.example/complaints/tap.jpg"] });
    expect(await read(`complaints/${id}`)).toMatchObject({ ownerId: owner, buildingId, tenancyId, raisedBy: tenant, category: "PLUMBING", about: "ROOM", text: "The bathroom tap is leaking", photos: ["https://files.example/complaints/tap.jpg"], status: "OPEN", lastBy: "TENANT", lastEvent: "CREATED" });
    expect(events).toEqual([{ type: "complaint", id }]);
    await expect(stays.raiseComplaint(s, { category: "OTHER", text: "He was rude", photos: [], aboutCaretaker: true })).rejects.toThrow(/no caretaker/);
    await expect(stays.raiseComplaint(s, { category: "FOOD", text: " ", photos: [] })).rejects.toThrow(/Describe the problem/);
    await expect(stays.raiseComplaint(s, { category: "FOOD", text: "Cold food", photos: ["a", "b", "c", "d"] })).rejects.toThrow(/up to 3 photos/);
    expect((await mine((all) => all.length > 0)).map((c) => c.id)).toEqual([id]);
  });

  test("about the caretaker once the place has one: Other, and marked for the owner only", async () => {
    // The Worker's part of a caretaker accepting the owner's invite.
    await admin.doc(`buildings/${buildingId}`).update({ members: { "caretaker-uid": "caretaker" }, memberNames: { "caretaker-uid": "Ravi" } });
    const s = await myStay((x) => x.hasCaretaker);
    expect(s.caretakers).toEqual({ "caretaker-uid": "Ravi" });
    const about = await stays.raiseComplaint(s, { category: "FOOD", text: "He keeps the gate locked early", photos: [], aboutCaretaker: true });
    expect(await read(`complaints/${about}`)).toMatchObject({ about: "CARETAKER", category: "OTHER", raisedBy: tenant });
    await admin.doc(`buildings/${buildingId}`).update({ members: {}, memberNames: {} });
    await admin.doc(`complaints/${about}`).delete();
  });

  test("the tenant replies on their own complaint, and a stranger can neither read nor reply", async () => {
    await signInAs("asha");
    const [c] = await mine((all) => all.length === 1);
    events.length = 0;
    await stays.replyToComplaint(c, " Still leaking this morning ");
    expect(events).toEqual([{ type: "complaint", id }]);
    const thread = await first<ComplaintMessage[]>((onData, onError) => stays.observeMessages(id, onData, onError), (all) => all.length > 0);
    expect(thread).toMatchObject([{ by: tenant, fromOwner: false, text: "Still leaking this morning" }]);
    expect(await read(`complaints/${id}`)).toMatchObject({ lastBy: "TENANT", lastEvent: "REPLY", status: "OPEN" });
    await expect(stays.replyToComplaint(c, "   ")).rejects.toThrow(/Write a reply/);

    await signInAs("stranger");
    expect(await first<Complaint[]>((onData, onError) => stays.observeMyComplaints(stranger, onData, onError))).toEqual([]);
    await expect(getDoc(doc(db, "complaints", id))).rejects.toMatchObject(DENIED);
    await expect(stays.replyToComplaint(c, "Me too")).rejects.toThrow(/refused/);
  });

  test("resolved by the owner, it can be reopened by the tenant; an open one can't", async () => {
    await signInAs("asha");
    const [open] = await mine();
    await expect(stays.reopenComplaint(open)).rejects.toThrow(/7 days/);

    await signInAs("owner");
    const [forOwner] = await first<Complaint[]>((onData, onError) => tools.observeComplaints(ownerScope(owner), onData, onError), (all) => all.length > 0);
    await tools.replyToComplaint(forOwner, "Plumber came today");
    await tools.setComplaintStatus(forOwner, "RESOLVED");

    await signInAs("asha");
    const [resolved] = await mine((all) => all[0]?.status === "RESOLVED");
    expect(resolved.lastByOwner).toBe(true);
    events.length = 0;
    await stays.reopenComplaint(resolved);
    expect(await read(`complaints/${id}`)).toMatchObject({ status: "OPEN", resolvedAt: null, lastBy: "TENANT", lastEvent: "REOPENED" });
    expect(events).toEqual([{ type: "complaint", id }]);
  });
});

describe("the notice board and notifications", () => {
  test("the tenant reads what the owner posted for the building", async () => {
    await signInAs("owner");
    await tools.postNotice(await building(), "Water cut tomorrow 10 to 2", true, new Date(Date.now() + 2 * DAY_MS));
    await signInAs("asha");
    const board = await first<BoardNotice[]>((onData) => stays.observeBoard(buildingId, onData), (all) => all.length > 0);
    expect(board).toMatchObject([{ text: "Water cut tomorrow 10 to 2", pinned: true, buildingId }]);
  });

  test("notifications come newest first and can only be marked read", async () => {
    const at = Date.now();
    // The Worker's part.
    await admin.doc(`users/${tenant}/inbox/n1`).set({ type: "rent_due", title: "Rent due", body: "₹9,000 for this month is due on the 5th.", createdAt: at - 1000, read: false });
    await admin.doc(`users/${tenant}/inbox/n2`).set({ type: "rent_not_received", title: "Payment not received", body: "Your owner couldn't find your payment.", propertyId: null, createdAt: at, read: false });
    await admin.doc(`users/${tenant}/inbox/junk`).set({ type: "x", title: "No body", createdAt: at });
    await signInAs("asha");
    const list = await first<InboxNotice[]>((onData) => stays.observeInbox(tenant, onData), (all) => all.length >= 2);
    expect(list.map((n) => [n.id, n.kind, n.read])).toEqual([
      ["n2", "rent_not_received", false],
      ["n1", "rent_due", false],
    ]);
    await stays.markInboxRead(tenant, ["n1", "n2"]);
    expect((await read(`users/${tenant}/inbox/n1`))?.read).toBe(true);
    await expect(updateDoc(doc(db, "users", tenant, "inbox", "n1"), { read: false })).rejects.toMatchObject(DENIED);
    await expect(updateDoc(doc(db, "users", tenant, "inbox", "n1"), { body: "You won a prize" })).rejects.toMatchObject(DENIED);

    await signInAs("stranger");
    // Refused: nothing to show (an earlier emission can come from this test's local cache).
    expect(await first<InboxNotice[]>((onData) => stays.observeInbox(tenant, onData), (all) => all.length === 0)).toEqual([]);
  });
});

describe("after the move-out", () => {
  test("the stay is still shown as ended, with its payments, and a new complaint is refused", async () => {
    // The owner recorded the move-out (the Worker keeps the link for the tenant's history).
    await admin.doc(`tenancies/${tenancyId}`).update({ leftAt: Date.now() });
    await signInAs("asha");
    const s = await myStay((x) => x.tenancy.leftAt !== null);
    expect(s.tenancy.payments).toEqual({ [month]: 9000 });
    expect(nextToPay(s, Date.now())).toBeNull();
    await expect(stays.raiseComplaint(s, { category: "OTHER", text: "Deposit not returned", photos: [] })).rejects.toThrow(/stay here has ended/);
  });
});
