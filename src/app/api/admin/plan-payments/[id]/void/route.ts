import { readJson, requireAuth, route } from "@/lib/server/http";
import { setPaymentVoid } from "@/lib/server/services/ops/payments";

/**
 * POST /api/admin/plan-payments/{id}/void
 * Body: { void: true to void, false to restore, reason, seen }. The owner's plan is not changed.
 */
export const POST = route<{ id: string }>(async (ctx, { id }) => setPaymentVoid(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
