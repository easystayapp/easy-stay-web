import { readJson, requireAuth, route } from "@/lib/server/http";
import { claimListings, claimPreview } from "@/lib/server/services/ops/field-claims";

/** What the link hands over, for whoever holds it (no sign-in needed to look). */
export const GET = route<{ token: string }>(async (ctx, { token }) => claimPreview(ctx.repos, token));

/** Body: { phone }. The signed-in person takes over the listings and becomes their owner. */
export const POST = route<{ token: string }>(async (ctx, { token }) => claimListings(ctx.repos, requireAuth(ctx), token, await readJson(ctx.req)));
