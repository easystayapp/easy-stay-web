import { requireAuth, route } from "@/lib/server/http";
import { searchListings } from "@/lib/server/services/ops/admin-listings";

/** GET /api/admin/properties?city=&status=&blocked=1&owner=<uid>&limit=<1-100> */
export const GET = route(async (ctx) => {
  const sp = new URL(ctx.req.url).searchParams;
  return searchListings(ctx.repos, requireAuth(ctx), { city: sp.get("city"), status: sp.get("status"), blocked: sp.get("blocked"), owner: sp.get("owner"), limit: sp.get("limit") });
});
