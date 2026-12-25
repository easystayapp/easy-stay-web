import { readJson, requireAuth, route } from "@/lib/server/http";
import { addOwnerTenant } from "@/lib/server/services/ops/owner-rooms";

/** Super admin only. Body: { bed, name, phone, rent, deposit?, joinedAt?, dueDay? } */
export const POST = route<{ id: string }>(async (ctx, { id }) => addOwnerTenant(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
