import { CATALOG_CACHE, publicRoute } from "@/lib/server/http";
import { getPlanCatalog } from "@/lib/server/services/plan-catalog";

/** Plan prices, offers and what each plan lists (public, cached): the owner dashboard and the app read it. */
export const GET = publicRoute(CATALOG_CACHE, async (ctx) => getPlanCatalog(ctx.repos));
