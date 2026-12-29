/** DPDP: consent toggles, data export, account deletion. In-app notification list lives here too. */
import { getAuth } from "firebase-admin/auth";
import { DomainError } from "@/lib/domain/errors";
import { PATHS, dataBackend, getPrivateStorage, type BatchOp, type Repositories } from "../../repositories";
import { COLLECTIONS } from "../../repositories/firestore/schema";
import type { Where } from "../../repositories/types";
import type { AppNotification, Case, Enquiry, Message, Verification } from "@/lib/domain/ops";
import type { AuthUser } from "../../auth";
import { getAdminApp } from "../../firebase-admin";
import { deleteMedia } from "../media";
import { accessFacts } from "./access";
import { audit, deleteMeta, getMeta, patchMeta, type AuditInput } from "./guard";
import { chunked, docId, planOf, usersRaw, without, type Raw } from "./team-shared";
import { docPrefix } from "./verification";

export async function getConsents(repos: Repositories, auth: AuthUser) {
  return (await getMeta(repos, auth.uid)).consents;
}

/** `core` can't be switched off (turn it off by deleting the account). */
export async function setConsents(repos: Repositories, auth: AuthUser, body: { marketing?: unknown; partnerSharing?: unknown }) {
  const cur = await getMeta(repos, auth.uid);
  const next = {
    ...cur.consents,
    marketing: typeof body.marketing === "boolean" ? body.marketing : cur.consents.marketing,
    partnerSharing: typeof body.partnerSharing === "boolean" ? body.partnerSharing : cur.consents.partnerSharing,
    updatedAt: Date.now(),
  };
  await patchMeta(repos, auth.uid, { consents: next });
  return next;
}

/** Everything we hold about the user, as one JSON document. */
export async function exportMyData(repos: Repositories, auth: AuthUser) {
  const [user, meta, saved, ratings, asSeeker, asOwner, cases, notes] = await Promise.all([
    repos.users.get(auth.uid),
    getMeta(repos, auth.uid),
    repos.saved.listByUser(auth.uid),
    repos.ratings.listByUser(auth.uid),
    repos.docs<Enquiry>(PATHS.enquiries).query({ where: [["seekerId", "==", auth.uid]], limit: 500 }),
    repos.docs<Enquiry>(PATHS.enquiries).query({ where: [["ownerId", "==", auth.uid]], limit: 500 }),
    repos.docs<Case>(PATHS.cases).query({ where: [["reporterId", "==", auth.uid]], limit: 500 }),
    repos.docs<AppNotification>(PATHS.notifications).query({ where: [["userId", "==", auth.uid]], limit: 500 }),
  ]);
  const threads = [...asSeeker, ...asOwner];
  const messages: Record<string, Message[]> = {};
  for (const t of threads) {
    messages[t.id] = (await repos.docs<Message>(PATHS.messages(t.id)).query({ where: [["senderId", "==", auth.uid]], limit: 1000 }));
  }
  const profile = without((user ?? {}) as Record<string, unknown>, "fcmTokens");
  return { exportedAt: new Date().toISOString(), profile, consents: meta.consents, kycStatus: meta.kyc, saved, ratings, enquiries: threads, myMessages: messages, reports: cases, notifications: notes };
}

/** The name left where a deleted person's own was, on records that belong to someone else too. */
const GONE = "Deleted user";

export type ErasureBlock = "admin" | "plan" | "rooms";

/**
 * Why an account can't be deleted yet, or null when it can. The same answer for the team
 * deleting someone (`deleteAccount`) and for a person deleting themselves: an admin is taken off
 * the team first, a paid plan is ended first, and properties with rooms are removed first (their
 * tenants' records hang on those, and are not this person's to erase).
 */
export async function erasureBlock(repos: Repositories, uid: string): Promise<ErasureBlock | null> {
  const raw = await usersRaw(repos).get(uid);
  if (raw?.superAdmin === true || (await accessFacts(repos, [uid])).admins.has(uid)) return "admin";
  const plan = planOf(raw);
  if (plan && plan.activeUntil > Date.now()) return "plan";
  if ((await repos.docs<Raw>("buildings").query({ where: [["ownerId", "==", uid]], limit: 1 })).length) return "rooms";
  return null;
}

const SELF_BLOCK: Record<ErasureBlock, string> = {
  admin: "You are on EasyStay’s admin team. Ask a super admin to remove you from it first, then delete your account.",
  plan: "Your paid plan is still running. Write to EasyStay support to end it first, then delete your account.",
  rooms: "You still have properties with rooms and tenant records in Manage. Delete those properties first, then delete your account.",
};

/**
 * Deletes the account. Listings and personal profile are removed; chat history is
 * anonymised (the other party keeps their conversation), and the auth user is deleted.
 */
export async function deleteMyAccount(repos: Repositories, auth: AuthUser, body: { confirm?: unknown }) {
  if (body.confirm !== "DELETE") throw new DomainError("invalid_input", 'Type "DELETE" to confirm.', { confirm: "required" });
  const block = await erasureBlock(repos, auth.uid);
  if (block) throw new DomainError("conflict", SELF_BLOCK[block]);
  const [user, listings] = await Promise.all([repos.users.get(auth.uid), repos.properties.listByOwner(auth.uid)]);
  // Who and how much, but not the name or email being erased: the log outlives the account.
  return eraseAccount(repos, auth.uid, {
    actorId: auth.uid, action: "user.delete_self", targetType: "user", targetId: auth.uid,
    before: { listings: listings.length, ownerTools: user?.owner?.enabled === true }, after: null,
  });
}

/** True when the profile is gone but the sign-in isn't: a deletion that stopped before its last step. */
export async function signInLeft(uid: string): Promise<boolean> {
  if (dataBackend() !== "firestore") return false;
  return getAuth(getAdminApp()).getUser(uid).then(
    () => true,
    (e: { code?: string }) => {
      if (e?.code === "auth/user-not-found") return false;
      throw e;
    },
  );
}

/** Every document of `path` matching `where`, read and handed over a batch at a time until none is left to read. */
async function eachBatch(repos: Repositories, path: string, where: Where[], work: (rows: Raw[]) => BatchOp[], { removes }: { removes: boolean }) {
  // Rows that stay after the write (a rename) are read once: 500 is far past what one person has.
  // Rows that are deleted leave the query, so it is simply asked again until it comes back empty.
  for (;;) {
    const rows = await repos.docs<Raw>(path).query({ where, limit: removes ? 400 : 500 });
    for (const part of chunked(work(rows))) await repos.batch(part);
    if (!removes || rows.length < 400) return;
  }
}

/**
 * The deletion itself: also what the team runs when it deletes an account from the admin console.
 * `entry` is its line in the audit log, written once the data is gone and before the sign-in is
 * removed: if that last step fails, the log already says what happened and the caller gets an
 * error (running the deletion again finishes it; every step only removes what is still there).
 */
export async function eraseAccount(repos: Repositories, uid: string, entry: AuditInput) {
  for (const p of await repos.properties.listByOwner(uid)) {
    await repos.properties.delete(p.id);
    await deleteMedia(p.photos.map((x) => x.path));
  }

  // Chats: the other side keeps theirs, without this person's name. Paged by the inbox's own
  // order (the index it already has), since renamed threads stay in the query.
  const enq = repos.docs<Enquiry>(PATHS.enquiries);
  for (const [side, name] of [["seekerId", "seekerName"], ["ownerId", "ownerName"]] as const) {
    let after: number | undefined;
    for (;;) {
      const page = await enq.query({ where: [[side, "==", uid]], orderBy: ["lastMessageAt", "desc"], limit: 400, after });
      if (!page.length) break;
      await repos.batch(page.map((t) => ({ op: "merge" as const, path: PATHS.enquiries, id: t.id, data: { status: "closed", [name]: GONE } })));
      if (page.length < 400) break;
      const [first, last] = [page[0].lastMessageAt, page[page.length - 1].lastMessageAt];
      // Threads sharing the last one's time would be skipped by starting after it, so the next page starts on it again.
      after = first === last ? last : last + 1;
    }
  }
  await eachBatch(repos, PATHS.notifications, [["userId", "==", uid]], (rows) => rows.map((n) => ({ op: "delete", path: PATHS.notifications, id: n.id })), { removes: true });
  // What they wrote for others to read stays, under no name: reviews, and visits they asked for (with their number).
  await eachBatch(repos, COLLECTIONS.reviews, [["userId", "==", uid]], (rows) => rows.map((r) => ({ op: "merge", path: COLLECTIONS.reviews, id: r.id, data: { reviewerName: GONE } })), { removes: false });
  await eachBatch(repos, "visits", [["seekerUid", "==", uid]], (rows) => rows.map((v) => ({ op: "merge", path: "visits", id: v.id, data: { seekerName: GONE, seekerPhone: "" } })), { removes: false });
  await repos.docs("planRequests").delete(uid);

  // Remove the owner's KYC / NOC files and review records.
  const vers = repos.docs<Verification>(PATHS.verifications);
  for (;;) {
    const rows = await vers.query({ where: [["ownerId", "==", uid]], limit: 200 });
    for (const v of rows) {
      // Only ever delete keys inside this owner's own KYC folder.
      const own = v.files.filter((f) => f.startsWith(docPrefix(uid)) && !f.includes(".."));
      await Promise.allSettled(own.map((f) => getPrivateStorage().delete(f)));
      await vers.delete(v.id);
    }
    if (rows.length < 200) break;
  }
  await deleteMeta(repos, uid);
  // The whole profile document: the name, email, phone, photo, owner request, saved list and push tokens on it.
  await repos.users.delete(uid);

  await audit(repos, entry);
  if (dataBackend() === "firestore") {
    try {
      await getAuth(getAdminApp()).deleteUser(uid);
    } catch (e) {
      if ((e as { code?: string })?.code !== "auth/user-not-found") {
        console.error(`[privacy] ${uid}: data erased, but the sign-in could not be deleted`, e);
        throw new DomainError("conflict", "The account’s data was deleted, but its sign-in could not be removed. Try again in a minute.");
      }
    }
  }
  return { ok: true };
}

export async function listMyNotifications(repos: Repositories, auth: AuthUser, after?: unknown) {
  const a = Number(after);
  const rows = await repos.docs<AppNotification>(PATHS.notifications).query({
    where: [["userId", "==", auth.uid]], orderBy: ["at", "desc"], limit: 30, after: a > 0 ? a : undefined,
  });
  return { items: rows, unread: rows.filter((n) => !n.read).length, next: rows.length === 30 ? rows[rows.length - 1].at : null };
}

export async function markNotificationsRead(repos: Repositories, auth: AuthUser, ids: unknown) {
  // Each id becomes a document path: one that isn't shaped like ours is refused, not passed on.
  const list = Array.isArray(ids) ? (ids as unknown[]).filter((i): i is string => typeof i === "string" && i.startsWith(`${auth.uid}_`)).slice(0, 50).map((i) => docId(i)) : [];
  await repos.batch(list.map((id) => ({ op: "merge" as const, path: PATHS.notifications, id, data: { read: true } })));
  return { ok: true };
}
