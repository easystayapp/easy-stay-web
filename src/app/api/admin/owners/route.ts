import { requireAuth, route } from "@/lib/server/http";
import { listOwners } from "@/lib/server/services/ops/directory";

/** GET /api/admin/owners?status=approved|blocked|rejected */
export const GET = route(async (ctx) => listOwners(ctx.repos, requireAuth(ctx), new URL(ctx.req.url).searchParams.get("status") ?? "approved"));
