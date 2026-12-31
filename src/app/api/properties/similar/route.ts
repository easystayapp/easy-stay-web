import { LISTINGS_CACHE, publicRoute } from "@/lib/server/http";
import { defaultCity } from "@/lib/server/services/content";
import { similarStays } from "@/lib/server/services/properties";

/** "More stays in {area}" for a listing (`id`, left out of the answer). Public, the same for every caller. */
export const GET = publicRoute(LISTINGS_CACHE, async (ctx) => {
  const q = new URL(ctx.req.url).searchParams;
  return similarStays(ctx.repos, { id: q.get("id") ?? "", city: q.get("city") || (await defaultCity(ctx.repos)), locality: q.get("locality") ?? "" });
});
