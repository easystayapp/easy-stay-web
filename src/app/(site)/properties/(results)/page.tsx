import { cookies } from "next/headers";
import { parseFilters, serializeFilters } from "@/lib/domain/search";
import { getRepositories } from "@/lib/server/repositories";
import { getCatalog } from "@/lib/server/services/content";
import { searchProperties } from "@/lib/server/services/properties";
import { PropertiesView, type InitialResults } from "./properties-view";

/**
 * Search results, with the first page rendered on the server so the listings are
 * in the HTML (for search engines and a faster first paint). Changing filters then
 * fetches in the browser as before.
 *
 * A link without a city (the header's "Find a stay") is answered for the city the visitor chose,
 * read from the cookie the browser sets with it, so the browser doesn't have to swap the default
 * city's results for theirs after loading. Reading a cookie makes a page render per request;
 * this one already does (it reads the search params), which is why it is read here and not in
 * the root layout or on the home page.
 */
/** Same name as CITY_COOKIE in src/lib/client/prefs.ts (a client module, so not imported here). */
const CITY_COOKIE = "easystay_city";

async function chosenCity(): Promise<string | null> {
  const raw = (await cookies()).get(CITY_COOKIE)?.value;
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function PropertiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string") params.set(k, v);

  let initial: InitialResults | null = null;
  let city: string | null = null;
  try {
    const repos = await getRepositories();
    const [catalog, chosen] = await Promise.all([getCatalog(repos), chosenCity()]);
    // A remembered city that is no longer offered falls back to the default one.
    city = chosen && catalog.cities.some((c) => c.label === chosen) ? chosen : catalog.defaultCity;
    const filters = parseFilters(params, city);
    initial = { key: serializeFilters(filters).toString(), data: await searchProperties(repos, filters) };
  } catch (err) {
    console.error("[properties] server render failed; the browser will load results", err);
  }
  return <PropertiesView initial={initial} city={city} />;
}
