import { readJson, requireAuth, route } from "@/lib/server/http";
import { assignQrCode, getQrCode, unassignQrCode } from "@/lib/server/services/ops/qr-codes";

type P = { code: string };

export const GET = route<P>(async (ctx, { code }) => getQrCode(ctx.repos, requireAuth(ctx), code));

/** Body: { kind: "building" | "listing", id }. Assigns a blank code to a property (any admin). */
export const PUT = route<P>(async (ctx, { code }) => assignQrCode(ctx.repos, requireAuth(ctx), code, await readJson(ctx.req)));

/** Takes the code off its property (super admins only). */
export const DELETE = route<P>(async (ctx, { code }) => unassignQrCode(ctx.repos, requireAuth(ctx), code));
