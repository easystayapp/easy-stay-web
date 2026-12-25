import { requireAuth, route } from "@/lib/server/http";
import { cancelClaimLink, createClaimLink } from "@/lib/server/services/ops/field-claims";

/** Makes the owner's claim link, ending any earlier one. The link is in this answer only. */
export const POST = route<{ id: string }>(async (ctx, { id }) => createClaimLink(ctx.repos, requireAuth(ctx), id));

/** Cancels the link that is out. */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => cancelClaimLink(ctx.repos, requireAuth(ctx), id));
