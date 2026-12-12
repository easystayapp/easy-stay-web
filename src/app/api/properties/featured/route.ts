import { LISTINGS_CACHE, publicRoute } from "@/lib/server/http";
import { defaultCity } from "@/lib/server/services/content";
import { featuredProperties } from "@/lib/server/services/properties";

/** Top 5 rated stays in a city, mixed across property types. Public, the same for every caller. */
export const GET = publicRoute(LISTINGS_CACHE, async (ctx) => {
  const city = new URL(ctx.req.url).searchParams.get("city") || (await defaultCity(ctx.repos));
  return { items: await featuredProperties(ctx.repos, city) };
});
