/**
 * Who can open the admin console. Three things grant it (see `requireAdmin`): the `admin` custom
 * claim and users.superAdmin, both set outside the console, and userMeta.admin, which is what this
 * screen adds and removes. Only a super admin (claim or flag) may change the team.
 */
import { getAuth } from "firebase-admin/auth";
import { DomainError } from "@/lib/domain/errors";
import type { UserMeta } from "@/lib/domain/ops";
import type { AdminTeam, AdminTeamMember } from "@/types/api";
import type { AuthUser } from "../../auth";
import { getAdminApp } from "../../firebase-admin";
import { dataBackend } from "../../repositories";
import { PATHS, type Repositories } from "../../repositories/types";
import { audit, getMeta, patchMeta, requireAdmin } from "./guard";
import { str, text, usersRaw, type Raw } from "./team-shared";

export async function isSuperAdmin(repos: Repositories, auth: AuthUser): Promise<boolean> {
  return auth.admin || (await usersRaw(repos).get(auth.uid))?.superAdmin === true;
}

export async function requireSuperAdmin(repos: Repositories, auth: AuthUser) {
  await requireAdmin(repos, auth);
  if (!(await isSuperAdmin(repos, auth))) throw new DomainError("forbidden", "Only a super admin can change the admin team.");
}

export async function listAdminTeam(repos: Repositories, auth: AuthUser): Promise<AdminTeam> {
  await requireAdmin(repos, auth);
  const [added, supers] = await Promise.all([
    repos.docs<UserMeta & { id: string }>(PATHS.userMeta).query({ where: [["admin", "==", true]], limit: 100 }),
    usersRaw(repos).query({ where: [["superAdmin", "==", true]], limit: 100 }),
  ]);
  const superIds = new Set(supers.map((u) => u.id));
  const ids = [...new Set([...superIds, ...added.map((m) => m.id), auth.uid])];
  const users = new Map((await usersRaw(repos).getMany(ids)).map((u) => [u.id, u]));
  const member = (id: string, kind: AdminTeamMember["kind"]): AdminTeamMember => ({
    uid: id, name: str(users.get(id)?.name) ?? "", email: str(users.get(id)?.email), kind, self: id === auth.uid,
    banned: added.find((m) => m.id === id)?.banned === true,
  });
  const items = [...[...superIds].map((id) => member(id, "super")), ...added.filter((m) => !superIds.has(m.id)).map((m) => member(m.id, "added"))];
  // Signed in through the claim alone: an admin, though no document says so.
  if (!items.some((m) => m.self)) items.unshift({ ...member(auth.uid, "super"), email: str(users.get(auth.uid)?.email) ?? auth.email ?? null });
  return { items: items.sort((a, b) => Number(b.kind === "super") - Number(a.kind === "super") || a.name.localeCompare(b.name)), canManage: await isSuperAdmin(repos, auth) };
}

async function findByEmail(repos: Repositories, email: string): Promise<Raw | null> {
  for (const e of new Set([email, email.toLowerCase()])) {
    const [hit] = await usersRaw(repos).query({ where: [["email", "==", e]], limit: 1 });
    if (hit) return hit;
  }
  if (dataBackend() !== "firestore") return null;
  // Auth's lookup ignores capitals, which Firestore can't.
  const uid = await getAuth(getAdminApp()).getUserByEmail(email).then((u) => u.uid, () => null);
  return uid ? usersRaw(repos).get(uid) : null;
}

/** Body: { email }: the Google account they sign in to EasyStay with. They must have signed in once. */
export async function addAdmin(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<AdminTeam> {
  await requireSuperAdmin(repos, auth);
  const email = text(body.email, 200);
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new DomainError("invalid_input", "Enter their email address.", { email: "invalid" });
  const u = await findByEmail(repos, email);
  if (!u) throw new DomainError("not_found", "No EasyStay account uses this email. Ask them to sign in at easystay.in once, then add them.", { email: "unknown" });
  const meta = await getMeta(repos, u.id);
  if (meta.banned) throw new DomainError("conflict", "This account is banned. Restore it before making it an admin.");
  if (meta.admin || u.superAdmin === true) throw new DomainError("conflict", "This person is already an admin.");
  await patchMeta(repos, u.id, { admin: true });
  await audit(repos, { actorId: auth.uid, action: "admin.add", targetType: "user", targetId: u.id, before: false, after: true, note: str(u.email) });
  return listAdminTeam(repos, auth);
}

export async function removeAdmin(repos: Repositories, auth: AuthUser, uid: string): Promise<AdminTeam> {
  await requireSuperAdmin(repos, auth);
  if (uid === auth.uid) throw new DomainError("forbidden", "You can’t remove yourself.");
  const u = await usersRaw(repos).get(uid);
  if (u?.superAdmin === true) throw new DomainError("conflict", "A super admin is set in the Firebase console and can’t be removed here.");
  if (!(await getMeta(repos, uid)).admin) throw new DomainError("conflict", "This person isn’t an admin added from here.");
  await patchMeta(repos, uid, { admin: false });
  await audit(repos, { actorId: auth.uid, action: "admin.remove", targetType: "user", targetId: uid, before: true, after: false, note: str(u?.email) });
  return listAdminTeam(repos, auth);
}
