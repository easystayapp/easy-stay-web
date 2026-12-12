import { LISTINGS_CACHE, publicRoute } from "@/lib/server/http";
import { defaultCity } from "@/lib/server/services/content";
import { searchSuggestions } from "@/lib/server/services/properties";

/** Search-box suggestions for a city (areas, listing names, types). Public, the same for every caller. */
export const GET = publicRoute(LISTINGS_CACHE, async (ctx) => {
  const p = new URL(ctx.req.url).searchParams;
  return { items: await searchSuggestions(ctx.repos, p.get("q") ?? "", p.get("city") || (await defaultCity(ctx.repos))) };
});
