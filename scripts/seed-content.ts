/**
 * Loads reference data and content (cities, app config, home/welcome content,
 * pages) into the database. Safe on the live database: by default it only
 * creates what's missing and never overwrites edits.
 *
 *   npm run seed:content                  # create missing documents
 *   npm run seed:content -- --env=prod    # the production project (.env.prod.local), with any of the others
 *   npm run seed:content -- --dry-run     # show what would happen
 *   npm run seed:content -- --overwrite   # replace existing documents with the seed values (emulator)
 *   npm run seed:content -- --overwrite --live   # the same on the live project: --live is required there
 *   npm run seed:content -- --overwrite --only=content/home   # limit to documents whose path starts with this
 *
 * `--overwrite` throws away edits the team made in Admin › Content, so against anything but an
 * emulator it also needs `--live`. The project is printed first either way.
 */
import { loadEnv } from "./lib/env";
import { liveGuard } from "./lib/target";

loadEnv();

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const overwrite = process.argv.includes("--overwrite");
  // Said, and checked, before the database is even opened.
  const guard = liveGuard({ env: process.env, emulatorVar: "FIRESTORE_EMULATOR_HOST", args: process.argv.slice(2), action: "replace existing content documents" });
  const target = process.env.DATA_BACKEND === "memory" ? "in-memory backend (nothing is kept)" : guard.target;
  console.log(`${dryRun ? "[dry run] " : ""}Content → ${target}${overwrite ? " (overwrite)" : ""}`);
  // A dry run writes nothing, so it may look at the live project without --live.
  if (overwrite && !dryRun && process.env.DATA_BACKEND !== "memory" && guard.refusal) {
    console.error(`\n${guard.refusal}\nRun it with --dry-run first to see what would be replaced.`);
    process.exit(1);
  }

  const { getRepositories } = await import("@/lib/server/repositories");
  const seed = await import("@/lib/server/seed/content");
  const repos = await getRepositories();

  let wrote = 0;
  const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7);
  const step = async (label: string, exists: boolean, write: () => Promise<void>) => {
    if (only && !label.startsWith(only)) return;
    const action = exists && !overwrite ? "keep" : exists ? "replace" : "create";
    console.log(`  ${action.padEnd(7)} ${label}`);
    if (action !== "keep" && !dryRun) {
      await write();
      wrote++;
    }
  };

  const cities = new Set((await repos.content.listCities()).map((c) => c.id));
  for (const c of seed.SEED_CITIES) await step(`cities/${c.id}`, cities.has(c.id), () => repos.content.upsertCity(c));
  await step("config/app", !!(await repos.content.getDoc("app")), () => repos.content.putDoc("app", seed.SEED_APP_CONFIG));
  await step("content/home", !!(await repos.content.getDoc("home")), () => repos.content.putDoc("home", seed.SEED_HOME));
  await step("content/welcome", !!(await repos.content.getDoc("welcome")), () => repos.content.putDoc("welcome", seed.SEED_WELCOME));
  for (const p of seed.SEED_PAGES) await step(`pages/${p.slug}`, !!(await repos.content.getPage(p.slug)), () => repos.content.putPage(p));

  console.log(dryRun ? "\nDry run — nothing written." : `\nWrote ${wrote} document(s).`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);

export {};
