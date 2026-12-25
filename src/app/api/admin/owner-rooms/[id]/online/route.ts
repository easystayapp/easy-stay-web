import { readJson, requireAuth, route } from "@/lib/server/http";
import { setOwnerRoomOnline } from "@/lib/server/services/ops/owner-rooms";

/** Super admin only. Body: { action: offer | withdraw | repost, bed? } */
export const POST = route<{ id: string }>(async (ctx, { id }) => setOwnerRoomOnline(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
