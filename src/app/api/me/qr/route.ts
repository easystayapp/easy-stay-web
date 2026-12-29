import { requireAuth, route } from "@/lib/server/http";
import { assignedQr } from "@/lib/server/services/ops/qr-codes";

/** GET /api/me/qr?kind=building|listing&id=: the QR code EasyStay assigned to the caller's property. Never makes one. */
export const GET = route(async (ctx) => {
  const sp = new URL(ctx.req.url).searchParams;
  return assignedQr(ctx.repos, requireAuth(ctx), { kind: sp.get("kind"), id: sp.get("id") });
});
