/**
 * Removing records for good: cases, reports, verification submissions, owner requests and plan
 * requests. Closing or deciding them is the normal end; deleting is for mistakes, tests and
 * duplicates, so it is a super admin's alone, needs a reason, and leaves an audit entry that
 * says what was removed.
 */
import { DomainError } from "@/lib/domain/errors";
import type { Case, Verification } from "@/lib/domain/ops";
import type { AuthUser } from "../../auth";
import { getPrivateStorage } from "../../repositories";
import { PATHS, type Repositories } from "../../repositories/types";
import { requireSuperAdmin } from "./admin-team";
import { audit } from "./guard";
import { text, usersRaw, withoutId, type Raw } from "./team-shared";
import { docPrefix } from "./verification";

async function start(repos: Repositories, auth: AuthUser, body: Record<string, unknown>): Promise<string> {
  await requireSuperAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this is being deleted.", { reason: "required" });
  return reason;
}

export async function deleteCase(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>) {
  const reason = await start(repos, auth, body);
  const c = await repos.docs<Case>(PATHS.cases).get(id);
  if (!c) throw new DomainError("not_found", "Case not found.");
  await repos.docs<Case>(PATHS.cases).delete(id);
  await audit(repos, { actorId: auth.uid, action: "case.delete", targetType: c.kind, targetId: id, before: { status: c.status, targetType: c.targetType, targetId: c.targetId, reason: c.reason }, after: null, note: reason });
  return { ok: true };
}

/** Every report on a listing, open or closed. */
export async function deleteReports(repos: Repositories, auth: AuthUser, propertyId: string, body: Record<string, unknown>) {
  const reason = await start(repos, auth, body);
  const store = repos.docs<Raw>("reports");
  const rows = await store.query({ where: [["propertyId", "==", propertyId]], limit: 500 });
  if (!rows.length) throw new DomainError("not_found", "There are no reports on this listing.");
  await Promise.all(rows.map((r) => store.delete(r.id)));
  await audit(repos, { actorId: auth.uid, action: "report.delete", targetType: "property", targetId: propertyId, before: rows.length, after: null, note: reason });
  return { ok: true, deleted: rows.length };
}

/** The submission and its uploaded documents. A badge it already earned is not taken back. */
export async function deleteVerification(repos: Repositories, auth: AuthUser, id: string, body: Record<string, unknown>) {
  const reason = await start(repos, auth, body);
  const store = repos.docs<Verification>(PATHS.verifications);
  const v = await store.get(id);
  if (!v) throw new DomainError("not_found", "Submission not found.");
  // Only ever delete keys inside this owner's own documents folder.
  const own = v.files.filter((f) => f.startsWith(docPrefix(v.ownerId)) && !f.includes(".."));
  await Promise.allSettled(own.map((f) => getPrivateStorage().delete(f)));
  await store.delete(id);
  await audit(repos, { actorId: auth.uid, action: "verification.delete", targetType: v.kind, targetId: v.subjectId, before: { status: v.status, ownerId: v.ownerId, files: v.files.length }, after: null, note: reason });
  return { ok: true };
}

/** Clears a waiting or turned-down owner request: the person is as if they had never asked, and may ask again. */
export async function deleteOwnerRequest(repos: Repositories, auth: AuthUser, uid: string, body: Record<string, unknown>) {
  const reason = await start(repos, auth, body);
  type Outcome = "missing" | "state" | { before: string };
  const outcome = await usersRaw(repos).update<Outcome>(uid, (cur) => {
    if (!cur) return { result: "missing" };
    if (cur.role !== "pending" && cur.role !== "rejected") return { result: "state" };
    const next = withoutId(cur);
    for (const k of ["role", "ownerRequest", "ownerRequestedAt", "rejectReason", "approvalNotice"]) delete next[k];
    return { next, result: { before: cur.role as string } };
  });
  if (outcome === "missing") throw new DomainError("not_found", "User not found.");
  if (outcome === "state") throw new DomainError("conflict", "Only a request that is waiting or was turned down can be deleted. An approved owner is blocked or deleted from their page.");
  await audit(repos, { actorId: auth.uid, action: "owner_request.delete", targetType: "user", targetId: uid, before: outcome.before, after: null, note: reason });
  return { ok: true };
}

export async function deletePlanRequest(repos: Repositories, auth: AuthUser, uid: string, body: Record<string, unknown>) {
  const reason = await start(repos, auth, body);
  const store = repos.docs<Raw>("planRequests");
  const r = await store.get(uid);
  if (!r) throw new DomainError("not_found", "This person has no plan request.");
  await store.delete(uid);
  await audit(repos, { actorId: auth.uid, action: "plan_request.delete", targetType: "user", targetId: uid, before: { tier: r.tier ?? null }, after: null, note: reason });
  return { ok: true };
}
