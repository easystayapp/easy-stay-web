/** Owner requests (admin guide §4.1): approve sets role "owner"; reject sets "rejected" + rejectReason. */
import { DomainError } from "@/lib/domain/errors";
import type { AdminOwnerRequest } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { newestFirst, ownerRequestRow, text, usersRaw, withoutId } from "./team-shared";

export async function listOwnerRequests(repos: Repositories, auth: AuthUser): Promise<{ items: AdminOwnerRequest[] }> {
  await requireAdmin(repos, auth);
  const rows = await usersRaw(repos).query({ where: [["role", "==", "pending"]], limit: 200 });
  return { items: rows.map(ownerRequestRow).sort(newestFirst((r) => r.requestedAt)) };
}

/**
 * Writes the role (and the reason, on reject) and nothing else: the Worker's
 * 15-minute job tells the person and starts free premium.
 */
export async function decideOwnerRequest(repos: Repositories, auth: AuthUser, uid: string, body: { decision?: unknown; reason?: unknown }) {
  await requireAdmin(repos, auth);
  const approve = body.decision === "approve";
  if (!approve && body.decision !== "reject") throw new DomainError("invalid_input", "Choose approve or reject.");
  const reason = text(body.reason, 300);
  if (!approve && !reason) throw new DomainError("invalid_input", "Give a reason the person will read.", { reason: "required" });

  const outcome = await usersRaw(repos).update(uid, (cur) => {
    if (!cur) return { result: "missing" as const };
    if (cur.role !== "pending") return { result: "handled" as const };
    return { next: { ...withoutId(cur), role: approve ? "owner" : "rejected", ...(approve ? {} : { rejectReason: reason }) }, result: "ok" as const };
  });
  if (outcome === "missing") throw new DomainError("not_found", "User not found.");
  if (outcome === "handled") throw new DomainError("conflict", "This request is no longer waiting. Someone may have handled it already.");

  await audit(repos, { actorId: auth.uid, action: `owner_request.${approve ? "approve" : "reject"}`, targetType: "user", targetId: uid, before: "pending", after: approve ? "owner" : "rejected", note: reason || null });
  return { ok: true };
}
