/**
 * Lists everyone who is both a caretaker and a tenant. The app now refuses that (a tenant can't
 * accept a caretaker invite, a caretaker can't join a stay), so this finds the people who were
 * already both before the rule. For each: the buildings they caretake (owner, paused or not) and
 * their stays that haven't ended, flagging a stay in a building they also caretake.
 *
 *   npm run report:tenant-caretakers                    # emulators (FIRESTORE_EMULATOR_HOST set)
 *   npm run report:tenant-caretakers -- --live          # the live database
 *   npm run report:tenant-caretakers -- [--live] --json # JSON on stdout instead of a table
 *
 * READ-ONLY: it only gets and lists documents and changes nothing, anywhere. Fixing anyone it
 * finds is left to a person (the owner removes the caretaker, or the stay ends).
 *
 * With FIRESTORE_EMULATOR_HOST set it reads only that emulator: .env.local (live credentials) is
 * not loaded and no credentials are used. The project is GCLOUD_PROJECT, else demo-easystay.
 */
import { initializeApp } from "firebase-admin/app";
import { FieldPath, getFirestore, type DocumentSnapshot, type Firestore, type Query } from "firebase-admin/firestore";
import { tenantCaretakers, type CaretakerBuilding, type StayDoc, type TenantCaretaker } from "../src/lib/server/services/ops/tenant-caretakers";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || "";
/** Firestore allows at most 30 values in an `in` filter. */
const IN_MAX = 30;
const PAGE = 500;

const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
/** Progress goes to stderr, so --json output stays clean. */
const note = (...a: unknown[]) => console.error(...a);

async function connect(): Promise<{ db: Firestore; target: string; project: string }> {
  for (const a of args) if (a !== "--live" && a !== "--json") throw new Error(`Unknown argument ${a}. Usage: npm run report:tenant-caretakers -- [--live] [--json]`);
  if (emulatorHost) {
    if (flag("live")) throw new Error("--live with FIRESTORE_EMULATOR_HOST set: unset one of them.");
    // No credentials and no .env.local: nothing here can reach the live project.
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    const project = process.env.GCLOUD_PROJECT?.trim() || "demo-easystay";
    const db = getFirestore(initializeApp({ projectId: project }, "report-emulator"));
    db.settings({ host: emulatorHost, ssl: false });
    return { db, target: `EMULATOR ${emulatorHost}`, project };
  }
  if (!flag("live")) throw new Error("Set FIRESTORE_EMULATOR_HOST to read the emulators, or pass --live to read the live database (reads only).");
  try {
    process.loadEnvFile(".env.local");
  } catch {
    /* rely on the shell environment */
  }
  const { getAdminApp } = await import("../src/lib/server/firebase-admin");
  const app = getAdminApp();
  return { db: getFirestore(app), target: "LIVE", project: String(app.options.projectId ?? "") };
}

/** Every document a query matches, a page at a time. */
async function all(q: Query): Promise<DocumentSnapshot[]> {
  const out: DocumentSnapshot[] = [];
  let last: DocumentSnapshot | undefined;
  for (;;) {
    const page = await (last ? q.startAfter(last) : q).limit(PAGE).get();
    out.push(...page.docs);
    if (page.size < PAGE) return out;
    last = page.docs[page.docs.length - 1];
  }
}

/** name and email of these users, by uid (missing users are left out). */
async function people(db: Firestore, uids: string[]): Promise<Map<string, { name: string; email: string }>> {
  const out = new Map<string, { name: string; email: string }>();
  for (const part of chunk([...new Set(uids)].filter(Boolean), PAGE)) {
    const snaps = await db.getAll(...part.map((uid) => db.doc(`users/${uid}`)), { fieldMask: ["name", "email"] });
    for (const s of snaps) {
      if (!s.exists) continue;
      const d = s.data() ?? {};
      out.set(s.id, { name: typeof d.name === "string" ? d.name : "", email: typeof d.email === "string" ? d.email : "" });
    }
  }
  return out;
}

function table(header: string[], rows: string[][]): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [line(header), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

async function main() {
  const { db, target, project } = await connect();
  note(`Target: ${target} · project ${project} · read-only`);
  const now = Date.now();

  const buildings: CaretakerBuilding[] = (
    await all(db.collection("buildings").select("ownerId", "name", "members", "teamUntil").orderBy(FieldPath.documentId()))
  ).map((s) => ({ id: s.id, ...s.data() }));

  // Only the stays of people listed as caretakers somewhere; the pure check keeps the live ones.
  const listed = new Set<string>();
  for (const b of buildings) {
    const members = b.members && typeof b.members === "object" ? (b.members as Record<string, unknown>) : {};
    for (const [uid, role] of Object.entries(members)) if (role === "caretaker" && uid !== b.ownerId) listed.add(uid);
  }
  const tenancies: StayDoc[] = [];
  for (const part of chunk([...listed], IN_MAX)) {
    const snaps = await all(db.collection("tenancies").where("linkedUid", "in", part).select("buildingId", "linkedUid", "leftAt").orderBy(FieldPath.documentId()));
    tenancies.push(...snaps.map((s) => ({ id: s.id, ...s.data() })));
  }
  note(`Read ${buildings.length} buildings, ${listed.size} listed caretakers, ${tenancies.length} of their stays.`);

  const found = tenantCaretakers(buildings, tenancies, now);
  const names = await people(db, [...found.map((p) => p.uid), ...found.flatMap((p) => p.caretakes.map((c) => c.ownerId))]);
  const who = (uid: string) => names.get(uid)?.name || names.get(uid)?.email || uid;
  const sameCount = found.filter((p) => p.sameBuilding).length;

  if (flag("json")) {
    const withNames = (p: TenantCaretaker) => ({
      ...p,
      name: names.get(p.uid)?.name ?? null,
      email: names.get(p.uid)?.email ?? null,
      caretakes: p.caretakes.map((c) => ({ ...c, ownerName: names.get(c.ownerId)?.name || null })),
    });
    console.log(JSON.stringify({ target, project, at: new Date(now).toISOString(), count: found.length, sameBuilding: sameCount, people: found.map(withNames) }, null, 2));
    return;
  }

  if (found.length) {
    const rows = found.map((p) => [
      names.get(p.uid)?.name || "(no name)",
      names.get(p.uid)?.email || "",
      p.uid,
      p.caretakes.map((c) => `${c.building} (owner ${who(c.ownerId)}${c.paused ? ", paused" : ""})`).join("; "),
      p.stays.map((s) => `${s.building} [${s.tenancyId}]`).join("; "),
      p.sameBuilding ? "YES" : "",
    ]);
    console.log(table(["Person", "Email", "Uid", "Caretakes", "Live stay", "Same building"], rows));
    console.log("");
  }
  console.log(`${found.length} ${found.length === 1 ? "person is" : "people are"} both a caretaker and a tenant (${sameCount} in the same building).`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
