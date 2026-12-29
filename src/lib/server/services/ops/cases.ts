/** Reports, grievances, 36 h takedowns, user bans and the audit trail. */
import { randomUUID } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { DomainError } from "@/lib/domain/errors";
import {
  CASE_KINDS, REPORT_REASONS, REPORT_REASON_LABEL, isOverdue, slaDeadlines, toAppReportReason,
  type AppReportReason, type AuditEntry, type Case, type CaseKind, type CaseTarget, type ReportReason,
} from "@/lib/domain/ops";
import type { AuthUser } from "../../auth";
import { PATHS, dataBackend, type BatchOp, type Repositories } from "../../repositories";
import { getAdminApp } from "../../firebase-admin";
import { isSuperAdmin } from "./admin-team";
import { assertActive, audit, freshMeta, notify, patchMeta, requireAdmin } from "./guard";
import { memoized } from "./memo";
import { moderateListing } from "./verification";
import { sendEvent } from "../events";
import { docId, isDocId, str, usersRaw, type Raw } from "./team-shared";

const store = (r: Repositories) => r.docs<Case>(PATHS.cases);

/** `reports/{propertyId}_{uid}`, exactly the keys the shared rules allow. */
interface AppReport {
  id: string;
  propertyId: string;
  ownerId: string;
  reporterUid: string;
  reason: AppReportReason;
  text: string;
  createdAt: number;
  status: "OPEN";
}

/** Report a listing/user (deduplicated per reporter + target) or file a grievance. */
export async function fileCase(
  repos: Repositories,
  auth: AuthUser,
  body: { kind?: unknown; targetType?: unknown; targetId?: unknown; reason?: unknown; details?: unknown },
) {
  await assertActive(repos, auth);
  const kind = (CASE_KINDS.includes(body.kind as CaseKind) ? body.kind : "report") as CaseKind;
  if (kind === "takedown") throw new DomainError("forbidden", "Takedown requests are created by admins.");
  const reason = body.reason as ReportReason;
  if (!REPORT_REASONS.includes(reason)) throw new DomainError("invalid_input", "Choose a reason.", { reason: "required" });
  const targetType: CaseTarget =
    body.targetType === "user" ? "user" : body.targetType === "message" ? "message" : body.targetType === "platform" ? "platform" : "property";
  // A grievance may be about EasyStay itself rather than one listing or person.
  // It becomes part of this case's id and is looked up as a listing: only a real id may pass.
  const targetId = targetType === "platform" ? "platform" : docId(body.targetId, "Missing target.");
  if (targetType === "platform" && kind !== "grievance") throw new DomainError("invalid_input", "Choose a listing to report.");
  const listing = targetType === "property" ? await repos.properties.get(targetId) : null;
  if (targetType === "property" && !listing) throw new DomainError("not_found", "Listing not found.");
  if (listing && kind === "report" && listing.ownerId === auth.uid) throw new DomainError("forbidden", "You can't report your own listing.");
  const details = typeof body.details === "string" ? body.details.trim().slice(0, 1000) : "";
  if (kind === "grievance" && details.length < 10) throw new DomainError("invalid_input", "Describe the problem in a few words.", { details: "required" });
  const now = Date.now();
  const id = kind === "report" ? `${targetId}_${auth.uid}` : `g_${now}_${randomUUID().slice(0, 6)}`;
  const fresh = {
    status: "open" as const, reason, details,
    ...slaDeadlines(kind, now), acknowledgedAt: null, resolvedAt: null, resolution: null, updatedAt: now,
  };
  const created = await store(repos).create(id, {
    kind, targetType, targetId, reporterId: auth.uid, ...fresh, assigneeId: null, createdAt: now,
  });
  let duplicate = !created;
  if (!created && kind === "report") {
    // A new report replaces the old one, as in the app: newest reason and details, reopened if it was closed.
    const before = await store(repos).get(id);
    duplicate = before?.status === "open" || before?.status === "acknowledged";
    await store(repos).merge(id, duplicate ? { reason, details, updatedAt: now } : fresh);
  }
  if (listing && kind === "report") {
    // The app's report (guide §8): one per person and listing, replaced on a new report, then the Worker tells admins.
    await repos.docs<AppReport>("reports").set(id, {
      propertyId: listing.id, ownerId: listing.ownerId, reporterUid: auth.uid,
      reason: toAppReportReason(reason), text: appReportText(reason, details), createdAt: now, status: "OPEN",
    });
    sendEvent(auth, { type: "report", id });
  }
  return { id, duplicate };
}

/** The app has four reasons; a finer web reason that maps to OTHER keeps its label in the text. */
function appReportText(reason: ReportReason, details: string): string {
  const label = toAppReportReason(reason) === "OTHER" && reason !== "other" ? REPORT_REASON_LABEL[reason] : "";
  return (label && details ? `${label}: ${details}` : label || details).slice(0, 500);
}

/** The caller's own reports and grievances, newest first, with SLA status (grievance tracker). */
export async function myCases(repos: Repositories, auth: AuthUser) {
  const rows = await store(repos).query({ where: [["reporterId", "==", auth.uid]], orderBy: ["createdAt", "desc"], limit: 50 });
  const now = Date.now();
  const titles = new Map(
    (await repos.properties.getMany([...new Set(rows.filter((c) => c.targetType === "property").map((c) => c.targetId))])).map((p) => [p.id, p.title]),
  );
  return {
    items: rows
      .filter((c) => c.kind !== "takedown")
      .map((c) => ({
        id: c.id, kind: c.kind, status: c.status, reason: c.reason, details: c.details,
        targetType: c.targetType, targetId: c.targetId, targetTitle: titles.get(c.targetId) ?? null,
        acknowledgeBy: c.acknowledgeBy, resolveBy: c.resolveBy, acknowledgedAt: c.acknowledgedAt,
        resolvedAt: c.resolvedAt, resolution: c.resolution, createdAt: c.createdAt, overdue: isOverdue(c, now),
      })),
  };
}

export async function listCases(repos: Repositories, auth: AuthUser, opts: { status?: unknown; kind?: unknown; overdue?: unknown; after?: unknown }) {
  await requireAdmin(repos, auth);
  if (opts.overdue === "1") {
    // Overdue is counted over new and acknowledged cases alike (see countQueues), so the list is too.
    const kind: [string, "==", unknown][] = typeof opts.kind === "string" ? [["kind", "==", opts.kind]] : [];
    const both = await Promise.all((["open", "acknowledged"] as const).map((s) => store(repos).query({ where: [["status", "==", s], ...kind], orderBy: ["createdAt", "asc"], limit: 100 })));
    const now = Date.now();
    const items = both.flat().map((c) => ({ ...c, overdue: isOverdue(c, now) })).filter((c) => c.overdue).sort((a, b) => a.createdAt - b.createdAt);
    return { items, next: null };
  }
  const where: [string, "==", unknown][] = [["status", "==", typeof opts.status === "string" ? opts.status : "open"]];
  if (typeof opts.kind === "string") where.push(["kind", "==", opts.kind]);
  const after = Number(opts.after);
  const rows = await store(repos).query({ where, orderBy: ["createdAt", "asc"], limit: 50, after: after > 0 ? after : undefined });
  const now = Date.now();
  const items = rows.map((c) => ({ ...c, overdue: isOverdue(c, now) }));
  return { items: opts.overdue === "1" ? items.filter((c) => c.overdue) : items, next: rows.length === 50 ? rows[rows.length - 1].createdAt : null };
}

/** acknowledge → resolve/reject. Resolving a takedown also hides the listing. */
export async function updateCase(
  repos: Repositories,
  auth: AuthUser,
  id: string,
  body: { action?: unknown; resolution?: unknown; hide?: unknown },
) {
  await requireAdmin(repos, auth);
  const c = await store(repos).get(id);
  if (!c) throw new DomainError("not_found", "Case not found.");
  const now = Date.now();
  const action = body.action;
  const resolution = typeof body.resolution === "string" ? body.resolution.trim().slice(0, 500) : "";
  if (action === "acknowledge") {
    if (c.status !== "open") throw new DomainError("conflict", "Already acknowledged.");
    await store(repos).merge(id, { status: "acknowledged", acknowledgedAt: now, assigneeId: auth.uid, updatedAt: now });
  } else if (action === "resolve" || action === "reject") {
    if (c.status === "resolved" || c.status === "rejected") throw new DomainError("conflict", "Already closed.");
    if (!resolution) throw new DomainError("invalid_input", "Write the resolution.", { resolution: "required" });
    if (action === "resolve" && body.hide === true && c.targetType === "property") {
      await moderateListing(repos, auth, c.targetId, { hide: true, reason: resolution });
    }
    const ops: BatchOp[] = [{
      op: "merge", path: PATHS.cases, id,
      data: {
        status: action === "resolve" ? "resolved" : "rejected", resolution, resolvedAt: now,
        acknowledgedAt: c.acknowledgedAt ?? now, assigneeId: c.assigneeId ?? auth.uid, updatedAt: now,
      },
    }];
    // A report made on the website is also the app's reports/{same id} (see fileCase). Both are
    // closed in one write, so the Reports page never keeps showing what was settled here.
    if (c.kind === "report" && c.targetType === "property" && (await repos.docs<Raw>("reports").get(id))?.status === "OPEN") {
      ops.push({ op: "merge", path: "reports", id, data: { status: "DONE", handledBy: auth.uid, handledAt: now, note: resolution.slice(0, 300) } });
    }
    await repos.batch(ops);
    await notify(repos, { userId: c.reporterId, type: "case_update", title: "Your report was reviewed", body: resolution.slice(0, 100), href: "/profile/reports" });
  } else {
    throw new DomainError("invalid_input", "Unknown action.");
  }
  await audit(repos, { actorId: auth.uid, action: `case.${String(action)}`, targetType: c.kind, targetId: id, before: c.status, after: action, note: resolution || null });
  return { ok: true };
}

/** Starts the 36-hour takedown clock for a listing (e.g. on a legal notice). */
export async function startTakedown(repos: Repositories, auth: AuthUser, body: { propertyId?: unknown; reason?: unknown; details?: unknown }) {
  await requireAdmin(repos, auth);
  const targetId = docId(body.propertyId, "Choose the listing.");
  if (!(await repos.properties.get(targetId))) throw new DomainError("not_found", "Listing not found.");
  // One clock per listing: a second takedown would start another 36 hours for the same notice.
  const running = (await store(repos).query({ where: [["targetId", "==", targetId], ["kind", "==", "takedown"]], limit: 100 })).some((c) => c.status === "open" || c.status === "acknowledged");
  if (running) throw new DomainError("conflict", "A takedown is already open for this listing. Resolve or reject that one first.");
  const now = Date.now();
  const id = `t_${targetId}_${now}`;
  await store(repos).set(id, {
    kind: "takedown", status: "open", targetType: "property", targetId, reporterId: auth.uid,
    reason: REPORT_REASONS.includes(body.reason as ReportReason) ? (body.reason as ReportReason) : "other",
    details: typeof body.details === "string" ? body.details.slice(0, 1000) : "",
    ...slaDeadlines("takedown", now), acknowledgedAt: null, resolvedAt: null, resolution: null, assigneeId: auth.uid,
    createdAt: now, updatedAt: now,
  });
  await audit(repos, { actorId: auth.uid, action: "takedown.start", targetType: "property", targetId, before: null, after: "open" });
  return { id, hideBy: now + 36 * 3_600_000 };
}

/**
 * Ban or unban. Also disables the Firebase Auth user and revokes sessions.
 *
 * Never a super admin (the flag, or the `admin` claim): they are set outside the console and
 * undone there. An admin added from the console only by a super admin, so one added admin can't
 * lock out another. The sign-in is disabled before anything is written here: if that fails,
 * nothing says "banned" about an account that can still sign in.
 */
export async function setBan(repos: Repositories, auth: AuthUser, uid: string, body: { banned?: unknown; reason?: unknown }) {
  await requireAdmin(repos, auth);
  if (uid === auth.uid) throw new DomainError("forbidden", "You can't ban yourself.");
  docId(uid, "User not found.");
  const banned = body.banned === true;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  if (banned && !reason) throw new DomainError("invalid_input", "Give a reason.", { reason: "required" });

  const live = dataBackend() === "firestore";
  const profile = await usersRaw(repos).get(uid);
  // Whether the account exists is Auth's to say: a profile is a document its owner can delete.
  const record = live
    ? await getAuth(getAdminApp()).getUser(uid).catch((e: { code?: string }) => {
        if (e?.code === "auth/user-not-found") return null;
        throw e;
      })
    : null;
  if (live ? !record : !profile && !(await repos.users.get(uid))) throw new DomainError("not_found", "User not found.");
  const superTarget = profile?.superAdmin === true || record?.customClaims?.admin === true;
  if (superTarget && banned) throw new DomainError("forbidden", "A super admin can’t be banned. Their access is removed in the Firebase console.");
  const meta = await freshMeta(repos, uid);
  if ((superTarget || meta.admin) && !(await isSuperAdmin(repos, auth))) throw new DomainError("forbidden", "Only a super admin can ban or restore an admin.");

  if (live) {
    const a = getAuth(getAdminApp());
    await a.updateUser(uid, { disabled: banned });
    if (banned) await a.revokeRefreshTokens(uid);
  }
  await patchMeta(repos, uid, { banned, bannedReason: banned ? reason : null });
  if (banned) {
    for (const p of await repos.properties.listByOwner(uid)) {
      if (p.status === "active") await repos.properties.update(p.id, { status: "paused", updatedAt: new Date() });
    }
  }
  await audit(repos, { actorId: auth.uid, action: banned ? "user.ban" : "user.unban", targetType: "user", targetId: uid, before: meta.banned === true, after: banned, note: reason || null });
  return { ok: true };
}

export async function listAudit(repos: Repositories, auth: AuthUser, opts: { targetId?: unknown; after?: unknown }) {
  await requireAdmin(repos, auth);
  const after = Number(opts.after);
  const rows = await repos.docs<AuditEntry>(PATHS.audit).query({
    where: typeof opts.targetId === "string" ? [["targetId", "==", opts.targetId]] : [],
    orderBy: ["at", "desc"], limit: 50, after: after > 0 ? after : undefined,
  });
  const names = await actorNames(repos, [...new Set(rows.map((r) => r.actorId).filter(isDocId))]);
  return { items: rows.map((r) => ({ ...r, actorName: names.get(r.actorId) ?? null })), next: rows.length === 50 ? rows[rows.length - 1].at : null };
}

/**
 * Who the actors of one page of the audit log are: the name on their profile, else its email,
 * from one batched read. People with neither (or no profile) are looked up in Firebase Auth in a
 * single call for all of them. Nobody found: left out, shown as unknown. Never stored.
 */
async function actorNames(repos: Repositories, uids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!uids.length) return names;
  for (const u of await usersRaw(repos).getMany(uids)) {
    const name = str(u.name)?.trim() || str(u.email)?.trim();
    if (name) names.set(u.id, name);
  }
  const unknown = uids.filter((uid) => !names.has(uid));
  if (unknown.length && dataBackend() === "firestore") {
    try {
      // getUsers takes up to 100 ids; a page holds 50 entries.
      const found = await getAuth(getAdminApp()).getUsers(unknown.slice(0, 100).map((uid) => ({ uid })));
      for (const u of found.users) {
        const name = u.displayName?.trim() || u.email?.trim();
        if (name) names.set(u.uid, name);
      }
    } catch (err) {
      console.error("audit: actor names could not be read from Auth", err);
    }
  }
  return names;
}

/** How long the queue counters are reused: the sidebar polls them, and every admin page shares one answer. */
const STATS_TTL_MS = 30_000;

/**
 * Dashboard counters. Each is one bounded query (capped at 100, shown as "100+"). The same for
 * every admin, so they are kept 30 seconds per instance and callers arriving together share one
 * count; `fresh` (a recount right after an action) skips that.
 */
export async function adminStats(repos: Repositories, auth: AuthUser, { fresh = false }: { fresh?: boolean } = {}) {
  await requireAdmin(repos, auth);
  return memoized("adminStats", STATS_TTL_MS, () => countQueues(repos), { fresh });
}

async function countQueues(repos: Repositories) {
  const now = Date.now();
  const [pending, open, ack] = await Promise.all([
    repos.docs(PATHS.verifications).query({ where: [["status", "==", "pending"]], limit: 100 }),
    store(repos).query({ where: [["status", "==", "open"]], limit: 100 }),
    store(repos).query({ where: [["status", "==", "acknowledged"]], limit: 100 }),
  ]);
  const overdue = [...open, ...ack].filter((c) => isOverdue(c, now)).length;
  return {
    pendingVerifications: pending.length,
    openCases: open.length,
    inProgressCases: ack.length,
    overdueCases: overdue,
    takedownsOpen: open.filter((c) => c.kind === "takedown").length,
    capped: pending.length === 100 || open.length === 100 || ack.length === 100,
  };
}
