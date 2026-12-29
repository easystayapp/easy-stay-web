import { readJson, requireAuth, route } from "@/lib/server/http";
import { createQrBatch, listQrCodes } from "@/lib/server/services/ops/qr-codes";

/** GET /api/admin/qr[?batch=]: every QR code, or the ones made together. Both methods: super admins only. */
export const GET = route(async (ctx) => listQrCodes(ctx.repos, requireAuth(ctx), new URL(ctx.req.url).searchParams.get("batch")));

/** Body: { count, label? }. Makes blank codes to print and assign later. */
export const POST = route(async (ctx) => createQrBatch(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
