/**
 * The five roles the admin console shows a person as. Nothing here is stored: each is
 * worked out from what already decides it, so it can never disagree with real access.
 *
 *   superAdmin  can open the admin console: the `admin` custom claim, userMeta.admin or
 *               users.superAdmin (the same test as `requireAdmin`)
 *   owner       users.role owner or admin (approved), or blocked (an owner whose tools are off),
 *               unless userMeta.requestsStopped: then "blocked" only keeps them from asking
 *   caretaker   listed in buildings.members as "caretaker" on someone else's building, paused
 *               or not (only the owner adds and removes them; memberNames keeps old names, so
 *               it is never read). users.role is never "caretaker": a stored copy would go stale
 *   tenant      linked to a stay that hasn't ended (tenancies.linkedUid, leftAt null)
 *   seeker      everyone else
 *
 * The first that fits wins: superAdmin, owner, caretaker, tenant, seeker. An owner may also
 * caretake someone else's building (tagged, not a different role). A caretaker can't join a
 * stay and a tenant can't accept a caretaker invite, so caretaker and tenant together only
 * come from data older than that rule; the console tags it rather than hiding either.
 *
 * users.role "pending" and "rejected" are owner requests, not roles: that person is still
 * a seeker, tenant or caretaker. Firestore stores no seeker role, so none of this can be queried.
 */
import { getAuth } from "firebase-admin/auth";
import type { AdminAccess, AdminUserWithAccess } from "@/types/api";
import { getAdminApp } from "../../firebase-admin";
import { dataBackend } from "../../repositories";
import { PATHS, type Repositories } from "../../repositories/types";
import { ms, type Raw } from "./team-shared";

const OWNER_ROLES = new Set(["owner", "admin", "blocked"]);
/** Firestore allows at most 30 values in an `in` filter; Auth's getUsers at most 100 ids. */
const IN_MAX = 30;
const AUTH_MAX = 100;
/** Reads for "everyone" stop here, in line with the All users cap. */
export const ALL_MAX = 5000;

const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export interface AccessFacts {
  admins: Set<string>;
  /** Everyone asked about who has a Firebase sign-in; null when that couldn't be read in full. */
  signIns: Set<string> | null;
  tenants: Set<string>;
  /** Stopped from asking to be an owner (userMeta.requestsStopped): blocked, but never an owner. */
  stopped: Set<string>;
  /** The buildings each caretaker is listed on (never their own), by uid. */
  caretaking: Map<string, Raw[]>;
  /** Caretakers whose owners' plans have run out on every building listing them (teamUntil passed). */
  paused: Set<string>;
  /**
   * A read of all buildings or all live stays stopped at ALL_MAX, so some caretakers or tenants
   * may be missing and a "paused" tag may be wrong.
   */
  capped: boolean;
}

export function accessOf(u: Raw, facts: AccessFacts): AdminAccess {
  if (u.superAdmin === true || facts.admins.has(u.id)) return "superAdmin";
  if (typeof u.role === "string" && OWNER_ROLES.has(u.role) && !facts.stopped.has(u.id)) return "owner";
  if (facts.caretaking.has(u.id)) return "caretaker";
  if (facts.tenants.has(u.id)) return "tenant";
  return "seeker";
}

/** The role and the tags beside it, as every user row carries them. */
export function accessFields(u: Raw, facts: AccessFacts): Pick<AdminUserWithAccess, "access" | "signInDeleted" | "requestsStopped" | "caretakerPaused" | "alsoTenant" | "alsoCaretaker"> {
  const access = accessOf(u, facts);
  const caretaker = facts.caretaking.has(u.id);
  return {
    access,
    signInDeleted: facts.signIns !== null && !facts.signIns.has(u.id),
    requestsStopped: facts.stopped.has(u.id),
    caretakerPaused: facts.paused.has(u.id),
    alsoTenant: caretaker && facts.tenants.has(u.id),
    alsoCaretaker: caretaker && (access === "owner" || access === "superAdmin"),
  };
}

/** The facts for these people, or for everyone when `uids` is left out (the All users table). */
export async function accessFacts(repos: Repositories, uids?: string[], { now = Date.now() }: { now?: number } = {}): Promise<AccessFacts> {
  const [meta, signIn, tenants, cared] = await Promise.all([
    metaFlags(repos, uids),
    signInFacts(uids),
    tenantIds(repos, uids),
    caretakerBuildings(repos, uids),
  ]);
  const caretaking = cared.byUid;
  const paused = new Set([...caretaking].filter(([, bs]) => bs.every((b) => (ms(b.teamUntil) ?? 0) <= now)).map(([uid]) => uid));
  return {
    admins: new Set([...meta.admins, ...signIn.admins]),
    signIns: signIn.ids,
    tenants: tenants.ids,
    stopped: new Set(meta.stopped),
    caretaking,
    paused,
    capped: tenants.capped || cared.capped,
  };
}

/** userMeta.admin and userMeta.requestsStopped: read for these people, or queried flag by flag for everyone. */
async function metaFlags(repos: Repositories, uids?: string[]): Promise<{ admins: string[]; stopped: string[] }> {
  const meta = repos.docs<Raw>(PATHS.userMeta);
  const ids = (rows: Raw[], flag: string) => rows.filter((m) => m[flag] === true).map((m) => m.id);
  if (uids) {
    const rows = await meta.getMany(uids);
    return { admins: ids(rows, "admin"), stopped: ids(rows, "requestsStopped") };
  }
  const [admins, stopped] = await Promise.all([
    meta.query({ where: [["admin", "==", true]], limit: ALL_MAX }),
    meta.query({ where: [["requestsStopped", "==", true]], limit: ALL_MAX }),
  ]);
  return { admins: ids(admins, "admin"), stopped: ids(stopped, "requestsStopped") };
}

/**
 * From Firebase Auth: the admins made with `npm run admin:create` (their claim is only there), and who
 * has a sign-in at all. `ids` is null when that isn't known for everyone asked about.
 */
async function signInFacts(uids?: string[]): Promise<{ admins: string[]; ids: Set<string> | null }> {
  if (dataBackend() !== "firestore") return { admins: [], ids: null };
  const auth = getAuth(getAdminApp());
  const isAdmin = (u: { customClaims?: Record<string, unknown> }) => u.customClaims?.admin === true;
  try {
    if (uids) {
      const pages = await Promise.all(chunk(uids, AUTH_MAX).map((part) => auth.getUsers(part.map((uid) => ({ uid })))));
      const found = pages.flatMap((p) => p.users);
      return { admins: found.filter(isAdmin).map((u) => u.uid), ids: new Set(found.map((u) => u.uid)) };
    }
    const admins: string[] = [];
    const ids = new Set<string>();
    let pageToken: string | undefined;
    let read = 0;
    do {
      const page = await auth.listUsers(1000, pageToken);
      admins.push(...page.users.filter(isAdmin).map((u) => u.uid));
      for (const u of page.users) ids.add(u.uid);
      read += page.users.length;
      pageToken = page.pageToken;
    } while (pageToken && read < ALL_MAX);
    return { admins, ids: pageToken ? null : ids };
  } catch (e) {
    // Shown as their other role rather than failing the whole list; the console's own check is unaffected.
    console.warn("[access] couldn't read admin claims from Firebase Auth:", (e as Error).message);
    return { admins: [], ids: null };
  }
}

/** People with a live stay; `capped` when everyone was asked for and the read stopped at ALL_MAX. */
async function tenantIds(repos: Repositories, uids?: string[]): Promise<{ ids: Set<string>; capped: boolean }> {
  const stays = repos.docs<Raw>("tenancies");
  const rows = uids
    ? (await Promise.all(chunk([...new Set(uids)], IN_MAX).map((part) => stays.query({ where: [["linkedUid", "in", part]], limit: 500 })))).flat()
    : await stays.query({ where: [["leftAt", "==", null]], limit: ALL_MAX + 1 });
  const capped = !uids && rows.length > ALL_MAX;
  const live = rows.slice(0, uids ? rows.length : ALL_MAX).filter((t) => t.leftAt == null && typeof t.linkedUid === "string" && t.linkedUid);
  return { ids: new Set(live.map((t) => t.linkedUid as string)), capped };
}

/**
 * A uid that is safe as one segment of a dotted field path (`members.<uid>`): the Admin SDK splits
 * the path on dots and refuses * ~ / [ ], and quotes the rest (a uid starting with a digit is fine).
 */
const PATH_SAFE = /^[^.*~/[\]]+$/;

/**
 * Buildings listing each person as "caretaker" in `members`, leaving out a building they own.
 * A few people: one equality query each on `members.<uid>` (the same query the app and the
 * rules use). Everyone, or a uid a path can't hold: read the buildings (up to ALL_MAX, `capped`
 * past that) and look in memory.
 */
async function caretakerBuildings(repos: Repositories, uids?: string[]): Promise<{ byUid: Map<string, Raw[]>; capped: boolean }> {
  const buildings = repos.docs<Raw>("buildings");
  const out = new Map<string, Raw[]>();
  const add = (uid: string, b: Raw) => {
    if (b.ownerId === uid) return;
    out.set(uid, [...(out.get(uid) ?? []), b]);
  };
  const ids = uids && [...new Set(uids)].filter(Boolean);
  if (ids && ids.every((uid) => PATH_SAFE.test(uid))) {
    const found = await Promise.all(ids.map((uid) => buildings.query({ where: [[`members.${uid}`, "==", "caretaker"]], limit: 500 })));
    ids.forEach((uid, i) => found[i].forEach((b) => add(uid, b)));
    return { byUid: out, capped: false };
  }
  const wanted = ids && new Set(ids);
  const all = await buildings.query({ limit: ALL_MAX + 1 });
  for (const b of all.slice(0, ALL_MAX)) {
    for (const [uid, role] of Object.entries((b.members ?? {}) as Record<string, unknown>)) {
      if (role === "caretaker" && (!wanted || wanted.has(uid))) add(uid, b);
    }
  }
  return { byUid: out, capped: all.length > ALL_MAX };
}
