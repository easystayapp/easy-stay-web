/** The accountCleanup Cloud Function's own code (functions-accounts/src/accounts.ts), and the site's profile deletion, on the emulator. */
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { afterAll, beforeAll, expect, test } from "vitest";
import { removeLeftProfile } from "../../../functions-accounts/src/accounts";

let app: App;
let db: Firestore;
const gone = async () => false;

beforeAll(() => {
  // Never a real project: this deletes with the Admin SDK, which no rule restricts.
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Run this on the emulators (npm run test:rules)");
  app = initializeApp({ projectId: "demo-easystay" }, "account-cleanup");
  db = getFirestore(app);
});
afterAll(() => deleteApp(app));

async function person(uid: string, data: Record<string, unknown> = {}) {
  await db.doc(`users/${uid}`).set({ name: "Asha", email: "asha@example.com", ...data });
  await db.doc(`users/${uid}/inbox/n1`).set({ title: "Rent due" });
}
const left = async (uid: string) => [(await db.doc(`users/${uid}`).get()).exists, (await db.collection(`users/${uid}/inbox`).get()).size];

test("the profile and its inbox go, and nobody else's; running again is harmless", async () => {
  await person("ac-old");
  await person("ac-new");
  expect(await removeLeftProfile(db, "ac-old", gone)).toEqual({ deleted: true });
  expect(await removeLeftProfile(db, "ac-old", gone)).toEqual({ deleted: true });
  expect(await left("ac-old")).toEqual([false, 0]);
  expect(await left("ac-new")).toEqual([true, 1]);
});

test("nothing goes while the sign-in exists or other records depend on the account", async () => {
  const kept = async (uid: string, why: string, signIn = gone) => {
    expect(await removeLeftProfile(db, uid, signIn)).toMatchObject({ deleted: false, why: expect.stringContaining(why) });
    expect(await left(uid)).toEqual([true, 1]);
  };
  await person("ac-live");
  await kept("ac-live", "sign-in exists", async () => true);
  for (const c of ["buildings", "properties", "verifications"]) {
    await person(`ac-${c}`);
    await db.doc(`${c}/ac-${c}`).set({ ownerId: `ac-${c}` });
    await kept(`ac-${c}`, c);
  }
  await person("ac-stay", { activeTenancyId: "t1" });
  await kept("ac-stay", "a stay");
  await person("ac-plan", { plan: { tier: "PREMIUM", activeUntil: Date.now() + 86_400_000 } });
  await kept("ac-plan", "a running plan");
});
