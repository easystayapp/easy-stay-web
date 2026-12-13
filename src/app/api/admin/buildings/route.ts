import { requireAuth, route } from "@/lib/server/http";
import { listBuildings } from "@/lib/server/services/ops/buildings";

/** GET /api/admin/buildings[?owner=uid]: owners' PGs and buildings with their counts (read-only). */
export const GET = route(async (ctx) => listBuildings(ctx.repos, requireAuth(ctx), { owner: new URL(ctx.req.url).searchParams.get("owner") }));
