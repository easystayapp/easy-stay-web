/** The guard the seed and admin scripts share: nothing is changed in the live project unless `--live` says so. */
import { expect, test } from "vitest";
import { liveGuard } from "../../../scripts/lib/target";

const live = { FIREBASE_PROJECT_ID: "easystay-prod" };

test("a live project is named, and refused without --live", () => {
  const g = liveGuard({ env: live, emulatorVar: "FIRESTORE_EMULATOR_HOST", args: ["--overwrite"], action: "replace content" });
  expect(g.target).toBe("LIVE project easystay-prod");
  expect(g.refusal).toContain("easystay-prod");
  expect(g.refusal).toContain("--live");
});

test("--live allows it", () => {
  expect(liveGuard({ env: live, emulatorVar: "FIRESTORE_EMULATOR_HOST", args: ["--overwrite", "--live"], action: "replace content" }).refusal).toBeNull();
});

test("an emulator needs no --live, each script by its own emulator", () => {
  const env = { ...live, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" };
  const fs = liveGuard({ env, emulatorVar: "FIRESTORE_EMULATOR_HOST", args: [], action: "replace content" });
  expect([fs.target, fs.refusal]).toEqual(["emulator 127.0.0.1:8080", null]);
  // The Firestore emulator says nothing about where accounts are created.
  expect(liveGuard({ env, emulatorVar: "FIREBASE_AUTH_EMULATOR_HOST", args: [], action: "create an admin" }).refusal).toContain("--live");
});

test("the project id falls back to the public one, and a missing one is still refused", () => {
  expect(liveGuard({ env: { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "pub" }, emulatorVar: "FIRESTORE_EMULATOR_HOST", args: [], action: "x" }).target).toBe("LIVE project pub");
  const none = liveGuard({ env: {}, emulatorVar: "FIRESTORE_EMULATOR_HOST", args: [], action: "x" });
  expect([none.target, none.refusal === null]).toEqual(["LIVE project (no project id set)", false]);
});
