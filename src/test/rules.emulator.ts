/**
 * What the shared firestore.rules must refuse, whoever asks: run with `npm run test:rules`
 * (Auth + Firestore emulators, the real rules file). Each case is a write someone could make
 * with the app's own SDK, signed in as an ordinary account. The legitimate version of the same
 * write sits beside it, so a rule that is merely too strict fails here too.
 */
import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, deleteField, doc, getFirestore, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { beforeAll, describe, expect, test } from "vitest";

const PROJECT = "demo-easystay";
const [fsHost, fsPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

const app = initializeApp({ projectId: PROJECT, apiKey: "fake-api-key" }, "rules-suite");
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, fsHost, Number(fsPort));
/** The Admin SDK skips the rules: it plays EasyStay's server and the Worker. */
const admin = adminFirestore(initAdmin({ projectId: PROJECT }, "rules-suite-admin"));

const run = Date.now();
const PASSWORD = "correct horse battery";
const emailOf = (name: string) => `rules-${name}-${run}@example.com`;
async function account(name: string, data: Record<string, unknown> = {}): Promise<string> {
  const { user } = await createUserWithEmailAndPassword(auth, emailOf(name), PASSWORD);
  await admin.doc(`users/${user.uid}`).set({ name, email: emailOf(name), ...data });
  return user.uid;
}
const signInAs = (name: string) => signInWithEmailAndPassword(auth, emailOf(name), PASSWORD);
const denied = (work: Promise<unknown>) => expect(work).rejects.toMatchObject({ code: "permission-denied" });
const allowed = (work: Promise<unknown>) => expect(work).resolves.toBeUndefined();

const DAY = 86_400_000;
const now = Date.now();
const listing = (ownerId: string, over: Record<string, unknown> = {}) => ({
  ownerId, name: "Sunrise PG", type: "PG_HOSTEL", city: "Hyderabad", locality: "Madhapur", rent: 8000,
  status: "PAUSED", publishedAt: now - DAY, expiresAt: now + 10 * DAY, totalViews: 0, periodViews: 0, dailyViews: {}, photoUrls: [], ...over,
});
const id = (name: string) => `rules-${name}-${run}`;

let owner = "";
let seeker = "";

beforeAll(async () => {
  owner = await account("owner", { role: "owner" });
  seeker = await account("seeker");
  await admin.doc(`properties/${id("hidden")}`).set(listing(owner));
  await admin.doc(`propertySafety/${id("hidden")}`).set({ id: id("hidden"), hidden: true, hiddenReason: "takedown" });
  await admin.doc(`properties/${id("shown")}`).set(listing(owner));
  await admin.doc(`propertySafety/${id("shown")}`).set({ id: id("shown"), hidden: false, healthScore: 80 });
  await admin.doc(`properties/${id("plain")}`).set(listing(owner));
  await admin.doc(`properties/${id("live")}`).set(listing(owner, { status: "ACTIVE" }));
  await admin.doc(`users/${seeker}`).set({ contacted: [id("live")] }, { merge: true });
});

describe("users/{uid}.email is the signed-in account's own", () => {
  test("someone else's address is refused, on an update and on a new document", async () => {
    await signInAs("seeker");
    await denied(updateDoc(doc(db, "users", seeker), { email: "founder@easystay.in" }));
    await denied(updateDoc(doc(db, "users", seeker), { email: deleteField() }));
    const { user } = await createUserWithEmailAndPassword(auth, emailOf("fresh"), PASSWORD);
    await denied(setDoc(doc(db, "users", user.uid), { name: "Fresh", email: "founder@easystay.in" }));
    await allowed(setDoc(doc(db, "users", user.uid), { name: "Fresh", email: emailOf("fresh") }));
  });

  test("the app's sign-in write (name, own email, photo) still goes through", async () => {
    await signInAs("seeker");
    await allowed(setDoc(doc(db, "users", seeker), { name: "Seeker", email: emailOf("seeker"), photoUrl: null, lastSignInAt: Date.now() }, { merge: true }));
    await allowed(updateDoc(doc(db, "users", seeker), { name: "A new name" }));
  });
});

describe("a listing the team hid stays offline", () => {
  test("its owner can't set it live or repost it, but can still edit it", async () => {
    await signInAs("owner");
    const hidden = doc(db, "properties", id("hidden"));
    await denied(updateDoc(hidden, { status: "ACTIVE" }));
    await denied(updateDoc(hidden, { status: "ACTIVE", publishedAt: Date.now(), expiresAt: Date.now() + 15 * DAY, periodViews: 0 }));
    await allowed(updateDoc(hidden, { rent: 8500 }));
    expect((await admin.doc(`properties/${id("hidden")}`).get()).get("status")).toBe("PAUSED");
  });

  test("a listing that isn't hidden goes live as before (with or without a safety document)", async () => {
    await signInAs("owner");
    await allowed(updateDoc(doc(db, "properties", id("shown")), { status: "ACTIVE" }));
    await allowed(updateDoc(doc(db, "properties", id("plain")), { status: "ACTIVE" }));
  });
});

describe("publishedAt can't be set ahead of now", () => {
  test("a future date is refused; a repost at the current time is allowed", async () => {
    await signInAs("owner");
    const live = doc(db, "properties", id("live"));
    await denied(updateDoc(live, { publishedAt: Date.UTC(2099, 0, 1) }));
    await allowed(updateDoc(live, { publishedAt: Date.now(), expiresAt: Date.now() + 15 * DAY, periodViews: 0 }));
  });
});

describe("a listing's end date", () => {
  test("may be 'never' (1 January 2100) or the app's 15 days, and nothing in between", async () => {
    await signInAs("owner");
    const live = doc(db, "properties", id("live"));
    const online = (expiresAt: number) => updateDoc(live, { publishedAt: Date.now(), expiresAt, periodViews: 0 });
    await allowed(online(NO_EXPIRY_MS));
    await denied(online(NO_EXPIRY_MS + 1));
    await denied(online(Date.now() + 60 * DAY));
    await allowed(online(Date.now() + 15 * DAY));
  });
});

describe("a review is checked field by field", () => {
  const review = (over: Record<string, unknown> = {}) => ({
    userId: seeker, propertyId: id("live"), reviewerName: "Seeker", relation: "VISITED",
    scores: { PROPERTY: 4, OWNER: 5, ENVIRONMENT: 3, VALUE: 4, FOOD: 2 }, text: "Clean rooms, good food.", updatedAt: Date.now(), ...over,
  });

  test("scores outside 0 to 5, unknown factors, and oversized names or text are refused", async () => {
    await signInAs("seeker");
    const ref = doc(db, "reviews", `r_${id("live")}_${seeker}`);
    await denied(setDoc(ref, review({ scores: { PROPERTY: 1_000_000 } })));
    await denied(setDoc(ref, review({ scores: { PROPERTY: 5, LUCK: 5 } })));
    await denied(setDoc(ref, review({ scores: { PROPERTY: "5" } })));
    await denied(setDoc(ref, review({ reviewerName: "x".repeat(81) })));
    await denied(setDoc(ref, review({ text: "x".repeat(2001) })));
  });

  test("an ordinary review, a partial one, and a later rename are allowed", async () => {
    await signInAs("seeker");
    const ref = doc(db, "reviews", `r_${id("live")}_${seeker}`);
    await allowed(setDoc(ref, review()));
    await allowed(setDoc(ref, review({ scores: { PROPERTY: 5 }, text: "" })));
    await allowed(updateDoc(ref, { reviewerName: "A new name" }));
  });
});

describe("featured time is not the owner's to write", () => {
  test("neither how long a listing is featured nor who featured it", async () => {
    await signInAs("owner");
    const live = doc(db, "properties", id("live"));
    await denied(updateDoc(live, { featuredUntil: Date.now() + 30 * DAY }));
    await denied(updateDoc(live, { featuredBy: "team" }));
    await allowed(updateDoc(live, { rent: 9000 }));
  });
});

describe("a listing's contact numbers belong to a listing", () => {
  const numbers = (ownerId: string) => ({ phone: "+91 98765 43210", whatsapp: null, method: "BOTH", ownerId });

  test("nobody can leave a contact document under a listing that doesn't exist", async () => {
    await signInAs("seeker");
    await denied(setDoc(doc(db, "properties", id("made-up"), "private", "contact"), numbers(seeker)));
    await signInAs("owner");
    await denied(setDoc(doc(db, "properties", id("made-up"), "private", "contact"), numbers(owner)));
  });

  test("an owner still publishes a listing and its numbers in one batch, and edits them later", async () => {
    await signInAs("owner");
    const fresh = doc(db, "properties", id("fresh"));
    const batch = writeBatch(db);
    // A new listing carries no counters: the rules refuse one that arrives with any.
    const uncounted: Record<string, unknown> = listing(owner, { status: "ACTIVE", publishedAt: Date.now(), expiresAt: Date.now() + 15 * DAY });
    for (const counter of ["totalViews", "periodViews", "dailyViews"]) delete uncounted[counter];
    batch.set(fresh, uncounted);
    batch.set(doc(fresh, "private", "contact"), numbers(owner));
    await allowed(batch.commit());
    await allowed(setDoc(doc(fresh, "private", "contact"), { ...numbers(owner), method: "CALL" }));
  });

  test("someone else can't attach their numbers to a listing another owner is publishing", async () => {
    await signInAs("seeker");
    await denied(setDoc(doc(db, "properties", id("live"), "private", "contact"), numbers(seeker)));
  });
});

describe("a UPI rent report the owner answered", () => {
  const report = (status: string) => ({
    ownerId: owner, buildingId: id("b"), tenancyId: id("t"), tenantUid: seeker, month: "202612", amount: 8000, utr: "123456789012", status,
  });

  test("Paid can be taken back to Not received (undo), and nothing else", async () => {
    await admin.doc(`rentMonths/${id("paid")}`).set(report("PAID"));
    await signInAs("owner");
    const paid = doc(db, "rentMonths", id("paid"));
    await denied(updateDoc(paid, { status: "SENT", markedAt: Date.now(), markedBy: owner }));
    await denied(updateDoc(paid, { status: "NOT_RECEIVED", markedAt: Date.now(), markedBy: owner, amount: 1 }));
    await allowed(updateDoc(paid, { status: "NOT_RECEIVED", markedAt: Date.now(), markedBy: owner }));
    // Not received is final until the tenant reports again (through the Worker).
    await denied(updateDoc(paid, { status: "PAID", markedAt: Date.now(), markedBy: owner }));
  });

  test("the tenant can't answer or undo their own report", async () => {
    await admin.doc(`rentMonths/${id("sent")}`).set(report("SENT"));
    await admin.doc(`rentMonths/${id("paid2")}`).set(report("PAID"));
    await signInAs("seeker");
    await denied(updateDoc(doc(db, "rentMonths", id("sent")), { status: "PAID", markedAt: Date.now(), markedBy: seeker }));
    await denied(updateDoc(doc(db, "rentMonths", id("paid2")), { status: "NOT_RECEIVED", markedAt: Date.now(), markedBy: seeker }));
  });
});

