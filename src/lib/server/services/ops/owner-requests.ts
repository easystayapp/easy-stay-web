/**
 * Owner requests (admin guide §4.1): approve sets role "owner"; reject sets "rejected" + rejectReason.
 * Stop sets role "blocked", which the shared rules keep out of the queue, and marks userMeta.requestsStopped
 * so the console knows they were never an owner. Allow undoes a stop: back to "rejected", free to ask again.
 */
import { DomainError } from "@/lib/domain/errors";
import type { AdminOwnerRequest } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { audit, freshMeta, patchMeta, requireAdmin } from "./guard";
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
 * Writes the role (and the reason, on reject) and nothing else on the profile: the Worker's
 * 15-minute job tells the person and starts free premium.
 *
 * A block is also kept in userMeta (`ownerBlocked`, and `requestsStopped` for a stop), which no
 * client can write: the profile is a document its owner may delete and make again, and a new one
 * says nothing about the block. So the note is written BEFORE the role on a stop (a failure in
 * between never leaves someone blocked without it), and an approval is refused while it stands,
 * whatever the profile says.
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
  const meta = await freshMeta(repos, uid);
  // Allow only undoes a stop: a blocked owner is unblocked from their page instead.
  if (decision === "allow" && !meta.requestsStopped) {
    throw new DomainError("conflict", "This person wasn't stopped from asking. A blocked owner is unblocked from their page.");
  }
  if (decision === "approve" && meta.requestsStopped) {
    const why = meta.requestsStoppedReason ? ` (“${meta.requestsStoppedReason}”)` : "";
    throw new DomainError("conflict", `EasyStay stopped this person from asking to be an owner earlier${why}, and that still stands. Allow them to ask again first.`);
  }
  if (decision === "approve" && meta.ownerBlocked) {
    throw new DomainError("conflict", "This person was blocked as an owner earlier, and that block still stands. Unblock them from their page before approving.");
  }

  const move = MOVES[decision];
  const refused = (outcome: "missing" | "handled") =>
    outcome === "missing"
      ? new DomainError("not_found", "User not found.")
      : new DomainError(
          "conflict",
          decision === "allow"
            ? "This person can already ask."
            : decision === "stop"
              ? "Only someone waiting for approval or rejected can be stopped."
              : "This request is no longer waiting. Someone may have handled it already.",
        );
  const noteBefore = { requestsStopped: meta.requestsStopped, requestsStoppedReason: meta.requestsStoppedReason, ownerBlocked: meta.ownerBlocked === true };
  if (decision === "stop") {
    // Checked first, so the note is never written about someone who can't be stopped.
    const cur = await usersRaw(repos).get(uid);
    if (!cur) throw refused("missing");
    if (!move.from.includes(cur.role as string)) throw refused("handled");
    await patchMeta(repos, uid, { requestsStopped: true, requestsStoppedReason: reason, ownerBlocked: true });
  }

  type Outcome = "missing" | "handled" | { before: string };
  let outcome: Outcome;
  try {
    outcome = await usersRaw(repos).update<Outcome>(uid, (cur) => {
      if (!cur) return { result: "missing" };
      if (!move.from.includes(cur.role as string)) return { result: "handled" };
      return { next: { ...withoutId(cur), role: move.to, ...(decision === "reject" ? { rejectReason: reason } : {}) }, result: { before: cur.role as string } };
    });
  } catch (e) {
    // The role wasn't written: take the note back, so nothing says "stopped" about a request still waiting.
    if (decision === "stop") await patchMeta(repos, uid, noteBefore).catch(() => {});
    throw e;
  }
  if (outcome === "handled" && decision === "allow") {
    // Stopped, but the profile isn't "blocked": it was made again since. Lifting the stop is
    // then only the server's note; the role they have now (a new request, say) stays.
    const role = (await usersRaw(repos).get(uid))?.role;
    await patchMeta(repos, uid, { requestsStopped: false, requestsStoppedReason: null, ownerBlocked: false });
    await audit(repos, { actorId: auth.uid, action: "owner_request.allow", targetType: "user", targetId: uid, before: "blocked", after: typeof role === "string" ? role : null, note: "The stop was only on the server’s record: the profile was made again since." });
    return { ok: true };
  }
  if (outcome === "missing" || outcome === "handled") {
    if (decision === "stop") await patchMeta(repos, uid, noteBefore);
    throw refused(outcome);
  }
  if (decision === "allow") await patchMeta(repos, uid, { requestsStopped: false, requestsStoppedReason: null, ownerBlocked: false });

  await audit(repos, { actorId: auth.uid, action: `owner_request.${decision}`, targetType: "user", targetId: uid, before: outcome.before, after: move.to, note: reason || null });
  return { ok: true };
}
