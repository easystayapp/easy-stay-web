/** Reference data and content from the database, through the shared cache (see ../cache.ts). */
import { citySpellings, greetingFor, popularLocalities, type Catalog, type Page } from "@/lib/domain/content";
import type { PropertyType } from "@/lib/domain/types";
import type { Repositories } from "../repositories";
import { LEGAL_PAGES, fillLegal } from "../seed/legal";
import { cachedRead, TAGS } from "../cache";

async function loadCatalog(repos: Repositories): Promise<Catalog> {
  const [allCities, app, home, welcome] = await Promise.all([
    repos.content.listCities(),
    repos.content.getDoc("app"),
    repos.content.getDoc("home"),
    repos.content.getDoc("welcome"),
  ]);
  const cities = allCities.filter((c) => c.active);
  const fallback = cities[0]?.label ?? "";
  return {
    cities,
    defaultCity: cities.find((c) => c.id === app?.defaultCityId)?.label ?? fallback,
    home: { budgets: [], categories: [], steps: [], highlights: [], faqs: [], ...home },
    welcome: welcome ?? { roles: [] },
    // Configs saved before a type existed have no greeting for it.
    greetings: { pg: "", room: "", flat: "", hotel: "", ...app?.greetings },
  };
}

/**
 * Cities, default city, home sections, welcome cards and greetings, through the shared cache
 * until any of them changes (tag `catalog`).
 */
export function getCatalog(repos: Repositories): Promise<Catalog> {
  return cachedRead({ key: ["catalog", "v1"], tags: [TAGS.catalog], revalidate: 3600 }, () => loadCatalog(repos));
}

export async function defaultCity(repos: Repositories): Promise<string> {
  return (await getCatalog(repos)).defaultCity;
}

/**
 * How `city` may be written on a stored listing, for `findCandidates` to read that city alone.
 * Empty (read every city, match in memory) for a city the catalog doesn't have, and when the
 * catalog can't be read: a list is then slower to fill, never wrong.
 */
export async function spellingsOf(repos: Repositories, city: string): Promise<string[]> {
  const catalog = await getCatalog(repos).catch(() => null);
  return citySpellings(city, catalog?.cities ?? []);
}

export async function popularIn(repos: Repositories, city: string): Promise<string[]> {
  return popularLocalities((await getCatalog(repos)).cities, city);
}

export async function greeting(repos: Repositories, type: PropertyType): Promise<string> {
  return greetingFor((await getCatalog(repos)).greetings, type);
}

/**
 * A page's text. Terms, privacy and delete-account always come from code
 * (`seed/legal.ts`) so they match what the app links to, with their blanks (support email,
 * legal name…) filled from what the team saved; the rest from the CMS.
 */
export async function getPage(repos: Repositories, slug: string): Promise<Page | null> {
  const legal = legalPage(slug);
  if (!legal) return repos.content.getPage(slug);
  return fillLegal(legal, await legalValues(repos));
}

/** The blanks of the legal pages the team filled in (Admin › Site pages), through the shared cache. */
export function legalValues(repos: Repositories): Promise<Record<string, string>> {
  return cachedRead({ key: ["legal-values", "v1"], tags: [TAGS.catalog], revalidate: 3600 }, async () => (await repos.content.getDoc("legal"))?.values ?? {});
}

/** Terms, privacy or delete-account, straight from code with its blanks unfilled: no database needed. Null for other slugs. */
export function legalPage(slug: string): Page | null {
  const legal = LEGAL_PAGES.find((p) => p.slug === slug);
  return legal ? structuredClone(legal) : null;
}
