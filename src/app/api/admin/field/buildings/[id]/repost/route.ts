import { requireAuth, route } from "@/lib/server/http";
import { repostFieldRooms } from "@/lib/server/services/ops/field-buildings";

/** Puts every room with a free bed back online. */
export const POST = route<{ id: string }>(async (ctx, { id }) => repostFieldRooms(ctx.repos, requireAuth(ctx), id));
