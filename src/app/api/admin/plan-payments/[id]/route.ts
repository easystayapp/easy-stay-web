import { readJson, requireAuth, route } from "@/lib/server/http";
import { correctPayment } from "@/lib/server/services/ops/payments";

/**
 * PATCH /api/admin/plan-payments/{id}
 * Body: { amount?, utr?, paidOn? (epoch ms), reason, seen (the record's history length the form saw) }
 * Corrects a payment record; the owner's plan is not changed.
 */
export const PATCH = route<{ id: string }>(async (ctx, { id }) => correctPayment(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
