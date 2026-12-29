import { requireAuth, route } from "@/lib/server/http";
import { ownerPropertyQr } from "@/lib/server/services/ops/qr-codes";

/** The owner's QR link for this listing, made the first time they ask for it. */
export const POST = route<{ id: string }>(async (ctx, { id }) => ownerPropertyQr(ctx.repos, requireAuth(ctx), id));
