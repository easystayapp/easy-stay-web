import { readJson, requireAuth, route } from "@/lib/server/http";
import { teamPropertyQr } from "@/lib/server/services/ops/qr-codes";

/** Body: { listingId }. The QR link for a property's To-Let board, made the first time it is asked for. */
export const POST = route(async (ctx) => teamPropertyQr(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
