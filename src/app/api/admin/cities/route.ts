import { requireAuth, route } from "@/lib/server/http";
import { listingCities } from "@/lib/server/services/ops/admin-listings";

/** Catalog cities for the admin listing filter (the admin host can't reach /api/catalog). */
export const GET = route(async (ctx) => listingCities(ctx.repos, requireAuth(ctx)));
