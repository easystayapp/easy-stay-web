import { CATALOG_CACHE, publicRoute } from "@/lib/server/http";
import { getCatalog } from "@/lib/server/services/content";

/** Cities, default city, home sections, welcome cards and greetings (public, cached). */
export const GET = publicRoute(CATALOG_CACHE, async (ctx) => getCatalog(ctx.repos));
