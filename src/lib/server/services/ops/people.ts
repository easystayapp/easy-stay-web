/** Users (admin guide §4.3): find, block / unblock via `role`, change free premium (`trialEndsAt`). */
import { getAuth } from "firebase-admin/auth";
import { DomainError } from "@/lib/domain/errors";
import { formatPhone, normalizeIndianMobile } from "@/lib/domain/format";
import type { AdminCaretakerOf, AdminUserDetail, AdminUserWithAccess } from "@/types/api";
import type { AuthUser } from "../../auth";
import { getAdminApp } from "../../firebase-admin";
import { dataBackend } from "../../repositories";
import type { Repositories, Where } from "../../repositories/types";
import { accessFacts, accessFields } from "./access";
import { audit, freshMeta, getMeta, patchMeta, requireAdmin } from "./guard";
import { historyOf } from "./payments";
import { lastPlanChange } from "./plans";
import { listingRow, ms, newestFirst, ownerRequestRow, propertiesRaw, str, text, userRow, usersRaw, withoutId, type Raw } from "./team-shared";

/** A user's page shows their latest payments; this many are read to find them. */
const PAYMENTS_SHOWN = 50;
const PAYMENTS_READ = 500;

/** Find people by id, email, Indian mobile number (any format) or exact name. */
export async function searchUsers(repos: Repositories, auth: AuthUser, query: unknown): Promise<{ items: AdminUserWithAccess[] }> {
  await requireAdmin(repos, auth);
  const q = text(query, 200);
  if (!q) return { items: [] };
  const store = usersRaw(repos);
  const found = new Map<string, Raw>();
  const add = (rows: (Raw | null)[]) => rows.forEach((r) => r && found.set(r.id, r));

  const lookups: Promise<(Raw | null)[]>[] = [];
  if (!q.includes("/")) lookups.push(store.get(q).then((r) => [r]));
  const where: Where[][] = [];
  const e164 = normalizeIndianMobile(q);
  if (q.includes("@")) {
    for (const e of new Set([q, q.toLowerCase()])) where.push([["email", "==", e]]);
    // Auth's email lookup ignores case, which Firestore can't.
    if (dataBackend() === "firestore") {
      lookups.push(getAuth(getAdminApp()).getUserByEmail(q).then((u) => store.get(u.uid)).then((r) => [r], () => []));
    }
  } else if (e164) {
    for (const p of new Set([e164, formatPhone(e164), e164.slice(3)])) where.push([["phone", "==", p]]);
  } else {
    where.push([["name", "==", q]]);
  }
  lookups.push(...where.map((w) => store.query({ where: w, limit: 20 })));
  for (const rows of await Promise.all(lookups)) add(rows);
  const rows = [...found.values()].slice(0, 20);
  const facts = await accessFacts(repos, rows.map((r) => r.id));
  return { items: rows.map((r) => ({ ...userRow(r), ...accessFields(r, facts) })) };
}

export async function userDetail(repos: Repositories, auth: AuthUser, uid: string, { now = Date.now() }: { now?: number } = {}): Promise<AdminUserDetail> {
  await requireAdmin(repos, auth);
  const u = await usersRaw(repos).get(uid);
  if (!u) throw new DomainError("not_found", "User not found.");
  const [listings, payments, request, meta, buildings, facts] = await Promise.all([
    propertiesRaw(repos).query({ where: [["ownerId", "==", uid]], limit: 100 }),
    // All of them (an owner pays a few times a year), sorted below: an unordered read stops at the
    // OLDEST 50, as the ids start with the time, and ordering in the query would need an index.
    repos.docs<Raw>("planPayments").query({ where: [["uid", "==", uid]], limit: PAYMENTS_READ }),
    repos.docs<Raw>("planRequests").get(uid),
    getMeta(repos, uid),
    repos.docs<Raw>("buildings").query({ where: [["ownerId", "==", uid]], limit: 500 }),
    accessFacts(repos, [uid], { now }),
  ]);
  const caretakers = new Set(buildings.flatMap((b) => Object.entries((b.members ?? {}) as Record<string, unknown>).filter(([, r]) => r === "caretaker").map(([id]) => id)));
  const teamUntil = buildings.map((b) => ms(b.teamUntil)).filter((t): t is number => t !== null);
  const change = lastPlanChange(u);
  const cared = facts.caretaking.get(uid) ?? [];
  const [changer, caredOwners] = await Promise.all([
    change ? usersRaw(repos).get(change.by) : null,
    usersRaw(repos).getMany([...new Set(cared.map((b) => String(b.ownerId ?? "")))].filter(Boolean)),
  ]);
  const ownerName = new Map(caredOwners.map((o) => [o.id, str(o.name) ?? str(o.email)]));
  const caretakerOf = cared
    .map((b): AdminCaretakerOf => ({
      buildingId: b.id, name: str(b.name) ?? "", ownerId: String(b.ownerId ?? ""), ownerName: ownerName.get(String(b.ownerId)) ?? null, teamUntil: ms(b.teamUntil) ?? 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.buildingId.localeCompare(b.buildingId));
  return {
    planChange: change && { ...change, byName: str(changer?.name) ?? str(changer?.email) },
    team: { caretakers: caretakers.size, until: teamUntil.length ? Math.max(...teamUntil) : null },
    caretakerOf,
    user: { ...userRow(u), ...accessFields(u, facts), ownerRequest: u.ownerRequest ? ownerRequestRow(u) : null, rejectReason: str(u.rejectReason), banned: meta.banned },
    listings: listings.map(listingRow).sort(newestFirst((l) => l.publishedAt)),
    payments: payments
      .map((p) => ({
        id: p.id, tier: String(p.tier ?? ""), months: Number(p.months ?? 0), amount: Number(p.amount ?? 0),
        utr: str(p.utr), paidOn: ms(p.paidOn) ?? 0, activeUntil: ms(p.activeUntil) ?? 0, by: String(p.by ?? ""),
        voided: p.voided === true, corrected: historyOf(p).some((h) => h.kind === "correct"),
      }))
      .sort(newestFirst((p) => p.paidOn))
      .slice(0, PAYMENTS_SHOWN),
    planRequest: request ? { tier: String(request.tier ?? ""), createdAt: ms(request.createdAt) } : null,
  };
}

const UNBLOCK_TO = ["owner", "pending"];
/** Only an approved owner (role owner, or admin: an owner who gets admin alerts) has owner tools to block. */
const BLOCKABLE = ["owner", "admin"];

/**
 * Block: role "blocked" (owner tools off at once; listings stay until they expire). Owners only.
 * Unblock: back to "owner", or "pending" to verify again.
 *
 * The block is also noted in userMeta (`ownerBlocked`), before the role is written: a person can
 * delete their profile and make it again without the role, and approving or handing listings to
 * that new profile is refused while the note stands. Unblocking clears it, also when the profile
 * it finds is no longer "blocked" for that reason.
 */
export async function setUserRole(repos: Repositories, auth: AuthUser, uid: string, body: { role?: unknown }) {
  await requireAdmin(repos, auth);
  const role = body.role;
  if (role !== "blocked" && !UNBLOCK_TO.includes(role as string)) throw new DomainError("invalid_input", "Choose blocked, owner or pending.");
  if (uid === auth.uid) throw new DomainError("forbidden", "You can't block or unblock yourself.");
  const meta = await freshMeta(repos, uid);
  if (role !== "blocked" && meta.requestsStopped) {
    throw new DomainError("conflict", "This person was stopped from asking, not blocked as an owner. Let them ask again from their owner request.");
  }
  type Problem = "missing" | "state" | "not_owner";
  type Outcome = { error: Problem; role?: unknown } | { before: string | null };
  const check = (cur: Raw | null): Problem | null => {
    if (!cur) return "missing";
    if (role === "blocked" ? cur.role === "blocked" : cur.role !== "blocked") return "state";
    if (role === "blocked" && !BLOCKABLE.includes(cur.role as string)) return "not_owner";
    return null;
  };
  const refused = (error: Problem) => {
    if (error === "missing") return new DomainError("not_found", "User not found.");
    if (error === "not_owner") return new DomainError("conflict", "Only an owner can be blocked. To stop someone using EasyStay at all, ban the account.");
    return new DomainError("conflict", role === "blocked" ? "This person is already blocked." : "Only a blocked person can be unblocked.");
  };
  const wasNoted = meta.ownerBlocked === true;
  if (role === "blocked") {
    // Checked first, so the note is never written about someone who can't be blocked.
    const problem = check(await usersRaw(repos).get(uid));
    if (problem) throw refused(problem);
    await patchMeta(repos, uid, { ownerBlocked: true });
  }
  let outcome: Outcome;
  try {
    outcome = await usersRaw(repos).update<Outcome>(uid, (cur) => {
      const error = check(cur);
      if (error) return { result: { error, role: cur?.role } };
      return { next: { ...withoutId(cur!), role }, result: { before: (cur!.role as string | undefined) ?? null } };
    });
  } catch (e) {
    if (role === "blocked") await patchMeta(repos, uid, { ownerBlocked: wasNoted }).catch(() => {});
    throw e;
  }
  if ("error" in outcome) {
    if (role === "blocked") await patchMeta(repos, uid, { ownerBlocked: wasNoted });
    if (outcome.error === "state" && role !== "blocked" && wasNoted) {
      // Blocked on the server's record only: the profile was made again since. The block is
      // lifted; the role the new profile has (a new request, say) is left for its own decision.
      const now = typeof outcome.role === "string" ? outcome.role : null;
      await patchMeta(repos, uid, { ownerBlocked: false });
      await audit(repos, { actorId: auth.uid, action: "user.unblock", targetType: "user", targetId: uid, before: "blocked", after: now, note: "The block was only on the server’s record: the profile was made again since." });
      return { ok: true };
    }
    throw refused(outcome.error);
  }
  if (role !== "blocked" && wasNoted) await patchMeta(repos, uid, { ownerBlocked: false });
  await audit(repos, { actorId: auth.uid, action: role === "blocked" ? "user.block" : "user.unblock", targetType: "user", targetId: uid, before: outcome.before, after: role });
  return { ok: true };
}

/** Free premium is given for up to this long from today, and can be ended as of today. */
const TRIAL_AHEAD_MS = 2 * 365 * 86_400_000;
const TRIAL_BACK_MS = 86_400_000;

/**
 * Free premium end (`trialEndsAt`, epoch ms). Rarely needed. Only an owner has free premium, and
 * the date must be a real one: today (to end it) up to two years on. Anything else, such as
 * seconds sent for milliseconds, would end or extend it by decades without anyone noticing.
 */
export async function setTrialEnd(repos: Repositories, auth: AuthUser, uid: string, body: { trialEndsAt?: unknown }, { now = Date.now() }: { now?: number } = {}) {
  await requireAdmin(repos, auth);
  const at = body.trialEndsAt;
  if (typeof at !== "number" || !Number.isFinite(at) || at < now - TRIAL_BACK_MS || at > now + TRIAL_AHEAD_MS) {
    throw new DomainError("invalid_input", "Choose a date from today up to two years ahead.", { trialEndsAt: "invalid" });
  }
  const u = await usersRaw(repos).get(uid);
  if (!u) throw new DomainError("not_found", "User not found.");
  if (!BLOCKABLE.includes(u.role as string)) throw new DomainError("not_eligible", "Only an owner has free premium. Approve this person as an owner first.");
  await usersRaw(repos).merge(uid, { trialEndsAt: at });
  await audit(repos, { actorId: auth.uid, action: "trial.set", targetType: "user", targetId: uid, before: ms(u.trialEndsAt), after: at });
  return { ok: true };
}
