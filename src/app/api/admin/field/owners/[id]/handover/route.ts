import { readJson, requireAuth, route } from "@/lib/server/http";
import { handoverFieldOwner } from "@/lib/server/services/ops/field";

/** Body: { account } (the owner's sign-in email or user id). Moves their listings to that account and makes it an owner. */
export const POST = route<{ id: string }>(async (ctx, { id }) => handoverFieldOwner(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
