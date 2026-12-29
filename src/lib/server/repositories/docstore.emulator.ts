/** The Firestore adapter's walk by document id, on the emulator: what account erasure relies on to reach every record. */
import { deleteApp, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { afterAll, beforeAll, expect, test } from "vitest";
import { firestoreBatch, firestoreDocStore } from "./docstore";

let app: App;
let fs: Firestore;

beforeAll(() => {
  // Never a real project: this writes with the Admin SDK, which no rule restricts.
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Run this on the emulators (npm run test:rules)");
  app = initializeApp({ projectId: "demo-easystay" }, "docstore-emulator");
  fs = getFirestore(app);
});
afterAll(() => deleteApp(app));

test("walking by document id reaches every match once, though all share one time and are rewritten on the way", async () => {
  const path = `walk-${Date.now()}`;
  const docs = Array.from({ length: 25 }, (_, i) => ({ op: "set" as const, path, id: `t${i}`, data: { who: "me", name: "Asha", at: 7000, id: "not-the-document-id" } }));
  await firestoreBatch(fs, [...docs, { op: "set", path, id: "t10x", data: { who: "other", name: "Someone else", at: 7000 } }]);
  const store = firestoreDocStore<{ id: string; name: string }>(fs, path);

  const seen: string[] = [];
  let afterId: string | null = null;
  for (;;) {
    const page: { id: string }[] = await store.query({ where: [["who", "==", "me"]], afterId, limit: 10 });
    if (!page.length) break;
    seen.push(...page.map((r) => r.id));
    await firestoreBatch(fs, page.map((r) => ({ op: "merge" as const, path, id: r.id, data: { name: "Deleted user" } })));
    afterId = page[page.length - 1].id;
  }
  expect(seen).toEqual(docs.map((d) => d.id).sort());
  expect(await store.count([["name", "==", "Deleted user"]])).toBe(25);
  expect(await store.get("t10x")).toMatchObject({ id: "t10x", name: "Someone else" });
});
