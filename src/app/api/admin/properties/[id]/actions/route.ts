import { readJson, requireAuth, route } from "@/lib/server/http";
import { adminListingAction } from "@/lib/server/services/ops/admin-listing-edit";

/** Body: { action: pause | resume | mark_rented | repost } */
export const POST = route<{ id: string }>(async (ctx, { id }) => adminListingAction(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
