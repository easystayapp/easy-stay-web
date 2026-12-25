import { readJson, requireAuth, route } from "@/lib/server/http";
import { verifyFieldBuilding } from "@/lib/server/services/ops/field-buildings";

/** Body: { verified } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => verifyFieldBuilding(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
