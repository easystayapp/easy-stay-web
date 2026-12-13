/**
 * Booking a visit from the website against the real firestore.rules (`npm run test:rules`).
 * The Admin SDK sets up the listings and plays the owner's app.
 */
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminFirestore } from "firebase-admin/firestore";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { beforeAll, expect, test } from "vitest";
import { DAY_MS } from "@/lib/manage/models";

const PROJECT = "demo-easystay";
const [fsHost, fsPort] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";

const app = initializeApp({ projectId: PROJECT, apiKey: "fake-api-key" }, "visits-test");
const auth = getAuth(app);
connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, fsHost, Number(fsPort));
const admin = adminFirestore(initAdmin({ projectId: PROJECT }, "visits-test-admin"));

const run = Date.now();
const PASSWORD = "correct horse battery";
const signUp = async (name: string) => (await createUserWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD)).user.uid;
const signInAs = (name: string) => signInWithEmailAndPassword(auth, `${name}-${run}@example.com`, PASSWORD);

let owner = "";
let seeker = "";
const NO_TIMES = `noslots-${run}`;
const OWN_TIMES = `ownslots-${run}`;

beforeAll(async () => {
  owner = await signUp("owner");
  seeker = await signUp("seeker");
  const listing = { ownerId: owner, name: "Test PG", status: "ACTIVE", type: "PG_HOSTEL", city: "Bengaluru", rent: 9000 };
  await admin.doc(`properties/${NO_TIMES}`).set(listing); // made on the website before visit times existed
  await admin.doc(`properties/${OWN_TIMES}`).set({ ...listing, visitSlots: ["10-12"] });
});

function request(propertyId: string, slot: string) {
  const d = new Date(Date.now() + DAY_MS);
  const now = Date.now();
  return setDoc(doc(db, "visits", `${propertyId}_${seeker}`), {
    propertyId, ownerId: owner, seekerUid: seeker, seekerName: "Kiran", seekerPhone: "", propertyName: "Test PG",
    date: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), slot, note: "", status: "REQUESTED",
    createdAt: now, updatedAt: now, lastBy: "SEEKER",
  });
}

test("a listing with no visit times takes a visit at any time from 8 am to 8 pm", async () => {
  await signInAs("seeker");
  await expect(request(NO_TIMES, "9-11")).rejects.toThrow(/permission/i);
  await request(NO_TIMES, "8-10");

  // The owner can suggest any of those times too.
  await signInAs("owner");
  const ref = doc(db, "visits", `${NO_TIMES}_${seeker}`);
  await updateDoc(ref, { status: "RESCHEDULED", slot: "18-20", updatedAt: Date.now(), lastBy: "OWNER" });
  expect((await admin.doc(`visits/${NO_TIMES}_${seeker}`).get()).get("slot")).toBe("18-20");
});

test("a listing with its own visit times takes only those", async () => {
  await signInAs("seeker");
  await expect(request(OWN_TIMES, "8-10")).rejects.toThrow(/permission/i);
  await request(OWN_TIMES, "10-12");
});
