import { readJson, requireAuth, route } from "@/lib/server/http";
import { createFieldListing } from "@/lib/server/services/ops/field";

/** Body: { ownerId, input, verified? } Adds a listing for an owner and publishes it. */
export const POST = route(async (ctx) => createFieldListing(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
