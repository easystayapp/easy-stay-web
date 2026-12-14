import { requireAuth, route } from "@/lib/server/http";
import { resetFeatures } from "@/lib/server/services/plan-catalog";

/** Replaces the features with the suggested list; plans keep their names and prices. */
export const POST = route(async (ctx) => resetFeatures(ctx.repos, requireAuth(ctx)));
