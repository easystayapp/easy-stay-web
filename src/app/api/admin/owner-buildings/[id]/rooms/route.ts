import { readJson, requireAuth, route } from "@/lib/server/http";
import { addOwnerRooms } from "@/lib/server/services/ops/owner-rooms";

/** Super admin only. Body: { floor, first, count, type, size, rent, deposit? } */
export const POST = route<{ id: string }>(async (ctx, { id }) => addOwnerRooms(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
