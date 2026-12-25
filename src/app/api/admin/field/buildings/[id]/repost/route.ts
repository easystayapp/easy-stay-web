import { requireAuth, route } from "@/lib/server/http";
import { repostFieldRooms } from "@/lib/server/services/ops/field-buildings";

/** Puts every room with a free bed back online for 15 days. */
export const POST = route<{ id: string }>(async (ctx, { id }) => repostFieldRooms(ctx.repos, requireAuth(ctx), id));
