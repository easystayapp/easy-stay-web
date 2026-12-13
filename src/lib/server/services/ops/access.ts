/**
 * The four roles the admin console shows a person as. Nothing here is stored: each is
 * worked out from what already decides it, so it can never disagree with real access.
 *
 *   superAdmin  can open the admin console: the `admin` custom claim, userMeta.admin or
 *               users.superAdmin (the same test as `requireAdmin`)
 *   owner       users.role owner or admin (approved), or blocked (an owner whose tools are off),
 *               unless userMeta.requestsStopped: then "blocked" only keeps them from asking
 *   tenant      linked to a stay that hasn't ended (tenancies.linkedUid, leftAt null)
 *   seeker      everyone else
 *
 * users.role "pending" and "rejected" are owner requests, not roles: that person is still
 * a seeker or tenant. Firestore stores no seeker role, so none of this can be queried.
 */
import { getAuth } from "firebase-admin/auth";
import type { AdminAccess } from "@/types/api";
import { getAdminApp } from "../../firebase-admin";
import { dataBackend } from "../../repositories";
import { PATHS, type Repositories } from "../../repositories/types";
import type { Raw } from "./team-shared";

const OWNER_ROLES = new Set(["owner", "admin", "blocked"]);
/** Firestore allows at most 30 values in an `in` filter; Auth's getUsers at most 100 ids. */
const IN_MAX = 30;
const AUTH_MAX = 100;
/** Reads for "everyone" stop here, in line with the All users cap. */
const ALL_MAX = 5000;

const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export interface AccessFacts {
  admins: Set<string>;
  tenants: Set<string>;
  /** Stopped from asking to be an owner (userMeta.requestsStopped): blocked, but never an owner. */
  stopped: Set<string>;
}

export function accessOf(u: Raw, facts: AccessFacts): AdminAccess {
  if (u.superAdmin === true || facts.admins.has(u.id)) return "superAdmin";
  if (typeof u.role === "string" && OWNER_ROLES.has(u.role) && !facts.stopped.has(u.id)) return "owner";
  if (facts.tenants.has(u.id)) return "tenant";
  return "seeker";
}

/** The facts for these people, or for everyone when `uids` is left out (the All users table). */
export async function accessFacts(repos: Repositories, uids?: string[]): Promise<AccessFacts> {
  const [meta, claimAdmins, tenants] = await Promise.all([metaFlags(repos, uids), claimAdminIds(uids), tenantIds(repos, uids)]);
  return { admins: new Set([...meta.admins, ...claimAdmins]), tenants, stopped: new Set(meta.stopped) };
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

/** Admins made with `npm run admin:create` carry the claim only in Firebase Auth. */
async function claimAdminIds(uids?: string[]): Promise<string[]> {
  if (dataBackend() !== "firestore") return [];
  const auth = getAuth(getAdminApp());
  const isAdmin = (u: { customClaims?: Record<string, unknown> }) => u.customClaims?.admin === true;
  try {
    if (uids) {
      const pages = await Promise.all(chunk(uids, AUTH_MAX).map((part) => auth.getUsers(part.map((uid) => ({ uid })))));
      return pages.flatMap((p) => p.users.filter(isAdmin).map((u) => u.uid));
    }
    const out: string[] = [];
    let pageToken: string | undefined;
    let read = 0;
    do {
      const page = await auth.listUsers(1000, pageToken);
      out.push(...page.users.filter(isAdmin).map((u) => u.uid));
      read += page.users.length;
      pageToken = page.pageToken;
    } while (pageToken && read < ALL_MAX);
    return out;
  } catch (e) {
    // Shown as their other role rather than failing the whole list; the console's own check is unaffected.
    console.warn("[access] couldn't read admin claims from Firebase Auth:", (e as Error).message);
    return [];
  }
}

async function tenantIds(repos: Repositories, uids?: string[]): Promise<Set<string>> {
  const stays = repos.docs<Raw>("tenancies");
  const rows = uids
    ? (await Promise.all(chunk([...new Set(uids)], IN_MAX).map((part) => stays.query({ where: [["linkedUid", "in", part]], limit: 500 })))).flat()
    : await stays.query({ where: [["leftAt", "==", null]], limit: ALL_MAX });
  return new Set(rows.filter((t) => t.leftAt == null && typeof t.linkedUid === "string" && t.linkedUid).map((t) => t.linkedUid as string));
}
