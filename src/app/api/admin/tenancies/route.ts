import { requireAuth, route } from "@/lib/server/http";
import { listTenancies } from "@/lib/server/services/ops/directory";

/** GET /api/admin/tenancies?status=current|past (read-only: the app owns tenancies). */
export const GET = route(async (ctx) => listTenancies(ctx.repos, requireAuth(ctx), new URL(ctx.req.url).searchParams.get("status") ?? "current"));
