/**
 * Owner requests (admin guide §4.1): approve sets role "owner"; reject sets "rejected" + rejectReason.
 * Stop sets role "blocked", which the shared rules keep out of the queue, and marks userMeta.requestsStopped
 * so the console knows they were never an owner. Allow undoes a stop: back to "rejected", free to ask again.
 */
import { DomainError } from "@/lib/domain/errors";
import type { AdminOwnerRequest } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, getMeta, patchMeta, requireAdmin } from "./guard";
import { newestFirst, ownerRequestRow, text, usersRaw, withoutId } from "./team-shared";

export async function listOwnerRequests(repos: Repositories, auth: AuthUser): Promise<{ items: AdminOwnerRequest[] }> {
  await requireAdmin(repos, auth);
  const rows = await usersRaw(repos).query({ where: [["role", "==", "pending"]], limit: 200 });
  return { items: rows.map(ownerRequestRow).sort(newestFirst((r) => r.requestedAt)) };
}

export const DECISIONS = ["approve", "reject", "stop", "allow"] as const;
export type OwnerRequestDecision = (typeof DECISIONS)[number];

/** The roles each decision may start from, and the role it leaves. */
const MOVES: Record<OwnerRequestDecision, { from: string[]; to: string }> = {
  approve: { from: ["pending"], to: "owner" },
  reject: { from: ["pending"], to: "rejected" },
  stop: { from: ["pending", "rejected"], to: "blocked" },
  allow: { from: ["blocked"], to: "rejected" },
};

/**
 * Writes the role (and the reason, on reject) and nothing else: the Worker's
 * 15-minute job tells the person and starts free premium.
 */
export async function decideOwnerRequest(repos: Repositories, auth: AuthUser, uid: string, body: { decision?: unknown; reason?: unknown }) {
  await requireAdmin(repos, auth);
  const decision = DECISIONS.find((d) => d === body.decision);
  if (!decision) throw new DomainError("invalid_input", "Choose approve, reject, stop or allow.");
  const reason = text(body.reason, 300);
  if ((decision === "reject" || decision === "stop") && !reason) {
    throw new DomainError("invalid_input", decision === "reject" ? "Give a reason the person will read." : "Give a reason for the audit log.", { reason: "required" });
  }
  if (uid === auth.uid && (decision === "stop" || decision === "allow")) throw new DomainError("forbidden", "You can't change this for yourself.");
  // Allow only undoes a stop: a blocked owner is unblocked from their page instead.
  if (decision === "allow" && !(await getMeta(repos, uid)).requestsStopped) {
    throw new DomainError("conflict", "This person wasn't stopped from asking. A blocked owner is unblocked from their page.");
  }

  const move = MOVES[decision];
  type Outcome = "missing" | "handled" | { before: string };
  const outcome = await usersRaw(repos).update<Outcome>(uid, (cur) => {
    if (!cur) return { result: "missing" };
    if (!move.from.includes(cur.role as string)) return { result: "handled" };
    return { next: { ...withoutId(cur), role: move.to, ...(decision === "reject" ? { rejectReason: reason } : {}) }, result: { before: cur.role as string } };
  });
  if (outcome === "missing") throw new DomainError("not_found", "User not found.");
  if (outcome === "handled") {
    throw new DomainError(
      "conflict",
      decision === "allow"
        ? "This person can already ask."
        : decision === "stop"
          ? "Only someone waiting for approval or turned down can be stopped."
          : "This request is no longer waiting. Someone may have handled it already.",
    );
  }
  if (decision === "stop") await patchMeta(repos, uid, { requestsStopped: true, requestsStoppedReason: reason });
  if (decision === "allow") await patchMeta(repos, uid, { requestsStopped: false, requestsStoppedReason: null });

  await audit(repos, { actorId: auth.uid, action: `owner_request.${decision}`, targetType: "user", targetId: uid, before: outcome.before, after: move.to, note: reason || null });
  return { ok: true };
}
