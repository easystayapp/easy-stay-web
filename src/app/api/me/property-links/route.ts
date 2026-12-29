import { requireAuth, route } from "@/lib/server/http";
import { propertyLinks } from "@/lib/server/services/property-links";

/** GET /api/me/property-links: the link names of the properties the caller owns or looks after, by building id. */
export const GET = route(async (ctx) => propertyLinks(ctx.repos, requireAuth(ctx)));
