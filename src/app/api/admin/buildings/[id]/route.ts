import { requireAuth, route } from "@/lib/server/http";
import { getBuilding } from "@/lib/server/services/ops/buildings";

/** GET /api/admin/buildings/{id}: rooms, tenants, complaints and listings of one building (read-only). */
export const GET = route<{ id: string }>(async (ctx, { id }) => getBuilding(ctx.repos, requireAuth(ctx), id));
