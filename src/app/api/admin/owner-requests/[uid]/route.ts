import { deleteOwnerRequest } from "@/lib/server/services/ops/records";
import { readJson, requireAuth, route } from "@/lib/server/http";
import { decideOwnerRequest } from "@/lib/server/services/ops/owner-requests";

/** Body: { decision: "approve" | "reject" | "stop" | "allow", reason? } (reason required to reject or stop) */
export const POST = route<{ uid: string }>(async (ctx, { uid }) => decideOwnerRequest(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
/** Super admin only. Body: { reason } */
export const DELETE = route<{ uid: string }>(async (ctx, { uid }) => deleteOwnerRequest(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
