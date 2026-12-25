import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteOwnerTenant, updateOwnerTenant } from "@/lib/server/services/ops/owner-rooms";

/** Super admin only. Body: any of { name, phone, rent, deposit, joinedAt, dueDay } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateOwnerTenant(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
/** Super admin only: a tenant who has moved out. Body: { reason } */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteOwnerTenant(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
