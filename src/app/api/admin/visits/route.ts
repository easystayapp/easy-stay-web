import { requireAuth, route } from "@/lib/server/http";
import { listAdminVisits } from "@/lib/server/services/ops/visits";

/** ?propertyId= or ?ownerId= narrows the list; otherwise the latest visit requests across EasyStay. */
export const GET = route(async (ctx) => {
  const q = new URL(ctx.req.url).searchParams;
  return listAdminVisits(ctx.repos, requireAuth(ctx), { propertyId: q.get("propertyId"), ownerId: q.get("ownerId") });
});
