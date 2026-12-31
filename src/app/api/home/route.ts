import { LISTINGS_CACHE, publicRoute } from "@/lib/server/http";
import { defaultCity } from "@/lib/server/services/content";
import { homeFeed } from "@/lib/server/services/properties";

/** Everything the home page lists for a city, in one answer. Public, the same for every caller. */
export const GET = publicRoute(LISTINGS_CACHE, async (ctx) => {
  const city = new URL(ctx.req.url).searchParams.get("city") || (await defaultCity(ctx.repos));
  return homeFeed(ctx.repos, city);
});
