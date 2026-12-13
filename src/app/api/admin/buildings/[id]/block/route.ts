import { readJson, requireAuth, route } from "@/lib/server/http";
import { blockBuildingListings } from "@/lib/server/services/ops/buildings";

/** Body: { reason } Blocks every listing of the building not blocked yet (adminBlocked + reason). */
export const POST = route<{ id: string }>(async (ctx, { id }) => blockBuildingListings(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
