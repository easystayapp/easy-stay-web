import { readJson, requireAuth, route } from "@/lib/server/http";
import { vacateOwnerTenant } from "@/lib/server/services/ops/owner-rooms";

/** Super admin only. Body: { toLet, reason? } */
export const POST = route<{ id: string }>(async (ctx, { id }) => vacateOwnerTenant(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
