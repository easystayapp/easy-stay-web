/** Listings (admin guide §4.2): search, Block with a reason the owner reads, Unblock. */
import { DomainError } from "@/lib/domain/errors";
import type { AdminListingRow } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories, Where } from "../../repositories/types";
import { audit, requireAdmin } from "./guard";
import { listingRow, newestFirst, propertiesRaw, text } from "./team-shared";

const STATUSES = ["ACTIVE", "PAUSED", "EXPIRED", "RENTED"];

/**
 * Equality filters only, so Firestore needs no composite index; sorted newest first here.
 * `limit` (1 to 100) trims the list, so the overview can ask for just the newest few.
 */
export async function searchListings(
  repos: Repositories,
  auth: AuthUser,
  f: { city?: unknown; status?: unknown; blocked?: unknown; owner?: unknown; limit?: unknown },
): Promise<{ items: AdminListingRow[] }> {
  await requireAdmin(repos, auth);
  const where: Where[] = [];
  const city = text(f.city, 100);
  const status = text(f.status, 20).toUpperCase();
  const owner = text(f.owner, 128);
  if (city) where.push(["city", "==", city]);
  if (STATUSES.includes(status)) where.push(["status", "==", status]);
  if (f.blocked === "1" || f.blocked === true) where.push(["adminBlocked", "==", true]);
  if (owner) where.push(["ownerId", "==", owner]);
  const asked = Number.parseInt(String(f.limit ?? ""), 10);
  const limit = Number.isFinite(asked) ? Math.min(100, Math.max(1, asked)) : 100;
  const rows = where.length
    ? await propertiesRaw(repos).query({ where, limit: 200 })
    : await propertiesRaw(repos).query({ orderBy: ["publishedAt", "desc"], limit });
  return { items: rows.map(listingRow).sort(newestFirst((l) => l.publishedAt)).slice(0, limit) };
}

/**
 * Writes adminBlocked (and the reason) only. Within 15 minutes the Worker pauses
 * the listing, removes it from search and tells the owner; unblocking tells them too.
 * Never writes status or adminBlockNotified.
 */
export async function setListingBlock(repos: Repositories, auth: AuthUser, id: string, body: { blocked?: unknown; reason?: unknown }) {
  await requireAdmin(repos, auth);
  const blocked = body.blocked === true;
  const reason = text(body.reason, 300);
  if (blocked && !reason) throw new DomainError("invalid_input", "Give a reason the owner will read.", { reason: "required" });
  const p = await propertiesRaw(repos).get(id);
  if (!p) throw new DomainError("not_found", "Listing not found.");
  await propertiesRaw(repos).merge(id, blocked ? { adminBlocked: true, adminBlockReason: reason } : { adminBlocked: false });
  await audit(repos, { actorId: auth.uid, action: blocked ? "listing.block" : "listing.unblock", targetType: "property", targetId: id, before: p.adminBlocked === true, after: blocked, note: reason || null });
  return { ok: true };
}

/** Cities for the listing filter. Inactive cities stay in, since old listings can sit in them. */
export async function listingCities(repos: Repositories, auth: AuthUser): Promise<{ items: { name: string; label: string }[] }> {
  await requireAdmin(repos, auth);
  const cities = [...(await repos.content.listCities())].sort((a, b) => a.order - b.order);
  return { items: cities.map((c) => ({ name: c.name, label: c.label })) };
}
