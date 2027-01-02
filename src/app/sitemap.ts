import type { MetadataRoute } from "next";
import { isPubliclyVisible } from "@/lib/domain/listing";
import { emptyFilters } from "@/lib/domain/search";
import { getRepositories } from "@/lib/server/repositories";
import { roomSlugs } from "@/lib/server/services/slugs";
import { landingIndex } from "@/lib/server/services/landing";
import { GUIDES } from "@/content/guides";
import { absoluteUrl } from "@/lib/seo";
import { listingPath } from "@/lib/domain/slug";

export const revalidate = 3600;

/** Home, browse page, city/area landing pages, info pages and every live listing (with photos). Refreshed hourly. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: absoluteUrl("/"), lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: absoluteUrl("/properties"), lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: absoluteUrl("/guides"), changeFrequency: "weekly", priority: 0.6 },
    ...GUIDES.map((g) => ({ url: absoluteUrl(`/guides/${g.slug}`), lastModified: new Date(g.updated), changeFrequency: "monthly" as const, priority: 0.6 })),
    ...["about", "help", "contact", "terms", "privacy", "delete-account"].map((p) => ({ url: absoluteUrl(`/${p}`), changeFrequency: "monthly" as const, priority: 0.3 })),
  ];
  try {
    const repos = await getRepositories();
    // Landing pages: every city, and every area that has at least one live listing.
    for (const c of await landingIndex(repos)) {
      if (!c.areas.length) continue; // no live listings: the page is noindex, so keep it out
      entries.push({ url: absoluteUrl(`/pg/${c.city}`), lastModified: c.updated ?? now, changeFrequency: "daily", priority: 0.85 });
      for (const a of c.areas) {
        entries.push({ url: absoluteUrl(`/pg/${c.city}/${a}`), lastModified: c.updated ?? now, changeFrequency: "daily", priority: 0.8 });
      }
    }
    const live = await repos.properties.findCandidates(emptyFilters(""), 5000);
    const visible = live.filter((p) => isPubliclyVisible(p, now)); // live, not expired, not blocked by EasyStay
    // The rooms of a property share one page: it is listed once.
    const names = await roomSlugs(repos, visible);
    const listed = new Set<string>();
    for (const p of visible) {
      const path = listingPath({ id: p.id, slug: names.get(p.id) ?? p.slug });
      if (listed.has(path)) continue;
      listed.add(path);
      entries.push({
        url: absoluteUrl(path),
        lastModified: p.updatedAt,
        changeFrequency: "weekly",
        priority: 0.7,
        // Listing photos, so they can appear in image search (absolute URLs only).
        images: p.photos.slice(0, 5).map((ph) => (ph.url.startsWith("http") ? ph.url : absoluteUrl(ph.url))),
      });
    }
  } catch (err) {
    console.error("[sitemap] could not load listings", err); // still serve the static entries
  }
  return entries;
}
