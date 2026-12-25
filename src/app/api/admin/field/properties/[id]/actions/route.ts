import { readJson, requireAuth, route } from "@/lib/server/http";
import { fieldListingAction } from "@/lib/server/services/ops/field";

/** Body: { action: "pause" | "resume" | "mark_rented" | "repost" | "confirm_available" } */
export const POST = route<{ id: string }>(async (ctx, { id }) =>
  fieldListingAction(ctx.repos, requireAuth(ctx), id, (await readJson<{ action?: unknown }>(ctx.req)).action),
);
