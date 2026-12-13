import { readJson, requireAuth, route } from "@/lib/server/http";
import { closeReports } from "@/lib/server/services/ops/reports";

/** Body: { note? } Closes every open report on the listing. */
export const POST = route<{ propertyId: string }>(async (ctx, { propertyId }) => closeReports(ctx.repos, requireAuth(ctx), propertyId, await readJson(ctx.req)));
