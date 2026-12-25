/**
 * Ratings and reviews, for the team: read the latest across every listing, or one listing's,
 * and remove one that breaks the rules. Removing is a super admin's alone and needs a reason.
 *
 * A listing's stored average is the Worker's to keep (see `refreshRatingSummary`): on the live
 * database it is recounted there, so the stars can lag a removal until the Worker next runs.
 */
import { DomainError } from "@/lib/domain/errors";
import type { Rating } from "@/lib/domain/types";
import type { AdminReview, AdminReviews } from "@/types/api";
import type { AuthUser } from "../../auth";
import type { Repositories } from "../../repositories/types";
import { isSuperAdmin, requireSuperAdmin } from "./admin-team";
import { audit, requireAdmin } from "./guard";
import { text } from "./team-shared";

const LIMIT = 200;

async function rows(repos: Repositories, list: Rating[]): Promise<AdminReview[]> {
  const ids = [...new Set(list.map((r) => r.propertyId))];
  const found = await Promise.all(ids.map((id) => repos.properties.get(id)));
  const listings = new Map(found.flatMap((p) => (p ? [[p.id, p] as const] : [])));
  return list
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((r) => {
      const p = listings.get(r.propertyId);
      return {
        propertyId: r.propertyId,
        userId: r.userId,
        listingName: p?.title || null,
        city: p?.location.city || null,
        authorName: r.authorName,
        relation: r.relation,
        combined: r.combined,
        review: r.review,
        verified: r.verified,
        at: r.updatedAt.getTime(),
      };
    });
}

/** `propertyId` narrows to one listing; otherwise the latest across EasyStay. */
export async function listAdminReviews(repos: Repositories, auth: AuthUser, propertyId: string | null): Promise<AdminReviews> {
  await requireAdmin(repos, auth);
  const id = propertyId?.trim() || null;
  const list = id ? await repos.ratings.listByProperty(id) : await repos.ratings.listRecent(LIMIT);
  return { items: await rows(repos, list), capped: !id && list.length >= LIMIT, canDelete: await isSuperAdmin(repos, auth) };
}

/** Body: { reason }. Super admin only. */
export async function deleteAdminReview(repos: Repositories, auth: AuthUser, propertyId: string, userId: string, body: Record<string, unknown>) {
  await requireSuperAdmin(repos, auth);
  const reason = text(body.reason, 300);
  if (!reason) throw new DomainError("invalid_input", "Say why this is being deleted.", { reason: "required" });
  const r = await repos.ratings.get(propertyId, userId);
  if (!r) throw new DomainError("not_found", "Review not found.");
  await repos.ratings.delete(propertyId, userId);
  await repos.properties.refreshRatingSummary(propertyId);
  await audit(repos, {
    actorId: auth.uid,
    action: "review.delete",
    targetType: "property",
    targetId: propertyId,
    before: { userId, authorName: r.authorName, combined: r.combined, review: r.review.slice(0, 500) },
    after: null,
    note: reason,
  });
  return { ok: true };
}
