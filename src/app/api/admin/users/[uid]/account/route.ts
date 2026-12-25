import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteAccount, getAccountEdit, updateAccount } from "@/lib/server/services/ops/accounts";

export const GET = route<{ uid: string }>(async (ctx, { uid }) => getAccountEdit(ctx.repos, requireAuth(ctx), uid));
/** Body: { name, phone, owner?: { enabled, contactPhone, whatsappPhone } } */
export const PUT = route<{ uid: string }>(async (ctx, { uid }) => updateAccount(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
/** Body: { reason } */
export const DELETE = route<{ uid: string }>(async (ctx, { uid }) => deleteAccount(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
