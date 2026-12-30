/**
 * Takes the end date off every listing that is live now, so it stays online until its owner takes
 * it off. New listings from the website have none already; this is for the ones posted before, and
 * for those the Android app posts for 15 days (run it again to catch them).
 *
 *   npm run listings:no-expiry                       # emulators (FIRESTORE_EMULATOR_HOST set): counts only
 *   npm run listings:no-expiry -- --live             # the live database: counts only
 *   npm run listings:no-expiry -- --live --write     # changes them
 *
 * Changes `expiresAt` and nothing else, on ACTIVE listings whose end date is still ahead. Listings
 * that already ran out are only counted: the place may be taken, so reposting is the owner's call.
 */
import { getFirestore } from "firebase-admin/firestore";
import { NO_EXPIRY_MS } from "../src/lib/domain/catalog";
import { envName, loadEnv, withoutEnv } from "./lib/env";
import { liveGuard } from "./lib/target";

const args = withoutEnv(process.argv.slice(2));

/** Live now, with a real end date ahead. 0 or none means it never ends for the website already, but the Worker hides it. */
const endsLater = (status: unknown, end: unknown, now: number) => status === "ACTIVE" && typeof end === "number" && end > now && end < NO_EXPIRY_MS;

async function main() {
  for (const a of args) if (a !== "--live" && a !== "--write") throw new Error(`Unknown argument ${a}. Usage: npm run listings:no-expiry -- [--env=prod] [--live] [--write]`);
  if (envName(process.argv.slice(2)) === "prod" || !process.env.FIRESTORE_EMULATOR_HOST) {
    loadEnv();
  }
  const guard = liveGuard({ env: process.env, emulatorVar: "FIRESTORE_EMULATOR_HOST", args, action: "read or change listings" });
  if (guard.refusal) throw new Error(guard.refusal);
  const write = args.includes("--write");
  console.log(`${write ? "Changing" : "Dry run on"} the ${guard.target}`);

  const { getAdminApp } = await import("../src/lib/server/firebase-admin");
  const db = getFirestore(getAdminApp());
  const now = Date.now();
  const live = await db.collection("properties").where("status", "==", "ACTIVE").select("status", "expiresAt").get();
  const due = live.docs.filter((d) => endsLater(d.get("status"), d.get("expiresAt"), now));
  const past = live.docs.filter((d) => typeof d.get("expiresAt") === "number" && d.get("expiresAt") > 0 && d.get("expiresAt") <= now).length;
  console.log(`${live.size} active listings: ${due.length} with an end date ahead, ${past} already past theirs (left alone).`);
  if (!write) {
    if (due.length) console.log("Add --write to take those end dates off.");
    return;
  }

  let changed = 0;
  let failed = 0;
  for (const { ref, id } of due) {
    try {
      // Checked again on what is stored now: its owner may have paused it or let it meanwhile.
      const done = await db.runTransaction(async (tx) => {
        const d = await tx.get(ref);
        if (!endsLater(d.get("status"), d.get("expiresAt"), Date.now())) return false;
        tx.update(ref, { expiresAt: NO_EXPIRY_MS });
        return true;
      });
      if (done) changed++;
    } catch (e) {
      failed++;
      console.error(`${id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`${changed} changed, ${failed} failed.${failed ? " Run it again for those." : ""}`);
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
