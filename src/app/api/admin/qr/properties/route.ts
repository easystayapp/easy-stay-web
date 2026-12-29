import { requireAuth, route } from "@/lib/server/http";
import { qrProperties } from "@/lib/server/services/ops/qr-codes";

/** GET /api/admin/qr/properties[?find=<website link or id>]: what a QR code can be assigned to. */
export const GET = route(async (ctx) => qrProperties(ctx.repos, requireAuth(ctx), new URL(ctx.req.url).searchParams.get("find")));
