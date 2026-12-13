/**
 * Enquiries, visit slots and chat.
 *
 * Reads: the inbox is one indexed query on the denormalised `enquiries` row;
 * a thread is one doc read plus one paged messages query.
 * New enquiries, replies and visit changes are off (spec §12): old threads are read-only until
 * they are deleted after launch.
 */
import { DomainError } from "@/lib/domain/errors";
import {
  type Enquiry,
  type Message,
} from "@/lib/domain/ops";
import type { AuthUser } from "../../auth";
import { PATHS, type Repositories } from "../../repositories";

type Side = "seeker" | "owner";
const store = (r: Repositories) => r.docs<Enquiry>(PATHS.enquiries);
const sideOf = (e: Enquiry, uid: string): Side => {
  if (e.seekerId === uid) return "seeker";
  if (e.ownerId === uid) return "owner";
  throw new DomainError("forbidden", "This conversation isn't yours.");
};

async function load(repos: Repositories, id: string, uid: string) {
  const e = await store(repos).get(id);
  if (!e) throw new DomainError("not_found", "Conversation not found.");
  return { e, side: sideOf(e, uid) };
}

/** Hides phone numbers and UPI ids until the owner has accepted. */
const PHONE = /(?:\+?\d[\s-]?){9,13}\d/g;
const UPI = /[\w.-]{2,}@[a-z]{2,}/gi;
export const maskContacts = (t: string) => t.replace(PHONE, "[number hidden]").replace(UPI, "[id hidden]");

/* ------------------------------------------------------------- send enquiry */

export const ENQUIRIES_OFF = "Messages are off on EasyStay. Call or WhatsApp the owner instead.";

/**
 * New enquiries are off (spec §12): owners on the app never saw them. Seekers
 * contact owners by call or WhatsApp (`contactOwner`), as in the app. Old
 * threads can't change; they are deleted after launch (spec §9 step 10).
 */
export async function sendEnquiry(): Promise<never> {
  throw new DomainError("conflict", ENQUIRIES_OFF);
}

/* ------------------------------------------------------------------- inbox */

export async function listInbox(
  repos: Repositories,
  auth: AuthUser,
  opts: { as: unknown; after?: unknown; status?: unknown },
) {
  const side: Side = opts.as === "owner" ? "owner" : "seeker";
  const where: [string, "==", unknown][] = [[side === "owner" ? "ownerId" : "seekerId", "==", auth.uid]];
  if (typeof opts.status === "string") where.push(["status", "==", opts.status]);
  const after = Number(opts.after);
  const rows = await store(repos).query({
    where,
    orderBy: ["lastMessageAt", "desc"],
    limit: 30,
    after: Number.isFinite(after) && after > 0 ? after : undefined,
  });
  return {
    items: rows.map((e) => ({
      ...e,
      unread: side === "owner" ? e.unreadOwner : e.unreadSeeker,
      counterpart: side === "owner" ? e.seekerName : e.ownerName,
    })),
    next: rows.length === 30 ? rows[rows.length - 1].lastMessageAt : null,
  };
}

/* ------------------------------------------------------------------ thread */

export async function getThread(repos: Repositories, auth: AuthUser, id: string) {
  const { e, side } = await load(repos, id, auth.uid);
  // Contact numbers are revealed to the seeker only after the owner accepts.
  let contact: { name: string; phone: string | null; whatsapp: string | null } | null = null;
  if (e.acceptedAt) {
    if (side === "seeker") {
      const p = await repos.properties.get(e.propertyId);
      contact = p ? { name: e.ownerName, phone: p.contact.phone, whatsapp: p.contact.whatsapp ?? p.contact.phone } : null;
    } else {
      const u = await repos.users.get(e.seekerId);
      contact = { name: e.seekerName, phone: u?.phone ?? null, whatsapp: u?.phone ?? null };
    }
  }
  const unreadKey = side === "owner" ? "unreadOwner" : "unreadSeeker";
  if (e[unreadKey] > 0) await store(repos).merge(id, { [unreadKey]: 0 });
  return { enquiry: { ...e, [unreadKey]: 0 }, side, contact };
}

export async function listMessages(repos: Repositories, auth: AuthUser, id: string, before?: unknown) {
  await load(repos, id, auth.uid);
  const rows = await repos.docs<Message>(PATHS.messages(id)).query({
    orderBy: ["at", "desc"],
    limit: 30,
    after: Number.isFinite(Number(before)) && Number(before) > 0 ? Number(before) : undefined,
  });
  return { items: rows.reverse(), next: rows.length === 30 ? rows[0].at : null };
}

/** Old threads are read-only: replying would reach nobody (the inbox redirects away). */
export async function postMessage(): Promise<never> {
  throw new DomainError("conflict", ENQUIRIES_OFF);
}

/* ------------------------------------------------- accept / decline / visit */

/** Visit and status changes on old threads are off too (spec §12). */
export async function act(): Promise<never> {
  throw new DomainError("conflict", ENQUIRIES_OFF);
}
