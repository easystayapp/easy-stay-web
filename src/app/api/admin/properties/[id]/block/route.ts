import { readJson, requireAuth, route } from "@/lib/server/http";
import { setListingBlock } from "@/lib/server/services/ops/admin-listings";

/** Body: { blocked: boolean, reason? } Sets adminBlocked / adminBlockReason only. */
export const POST = route<{ id: string }>(async (ctx, { id }) => setListingBlock(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
