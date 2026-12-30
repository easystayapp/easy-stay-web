/** SEO helpers: canonical site URL and shared strings. */
import { PROPERTY_TYPE_SHORT } from "@/lib/domain/catalog";
import { adminOrigin } from "@/lib/domain/hosts";
import { slugify } from "@/lib/domain/landing";

export const SITE_NAME = "EasyStay";
export const SITE_TAGLINE = "Find your stay. Connect directly.";
export const DEFAULT_DESCRIPTION =
  "Find PGs, hostels, rooms and flats for rent across India. Browse without signing up, then call or WhatsApp the owner directly — no brokers, no brokerage.";

/** Canonical public origin (no trailing slash). Set NEXT_PUBLIC_SITE_URL in production. */
export function siteUrl(): string {
  const v = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || "easystay.in";
  const withProto = /^https?:\/\//.test(v) ? v : `https://${v}`;
  return withProto.replace(/\/+$/, "");
}

export const absoluteUrl = (path = "/") => `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;

/** The admin console on its own origin (see proxy.ts): admin.easystay.in, or uat.admin.easystay.in in testing. */
export const adminUrl = (path = "/") => `${adminOrigin(siteUrl())}${path}`;

/** "PG / Hostel" etc. for titles. */
export const typeNoun = (t: keyof typeof PROPERTY_TYPE_SHORT) => PROPERTY_TYPE_SHORT[t] ?? "Stay";

/** Safe JSON for <script type="application/ld+json"> (escapes "<"). */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");

/**
 * `openGraph` for a page. Next merges metadata shallowly, so a page that sets its own `openGraph`
 * drops the root layout's: the site name and locale are put back here.
 */
export const pageOpenGraph = <T extends object>(og: T) => ({ siteName: SITE_NAME, locale: "en_IN", ...og });

/**
 * The city a listing's address names (/properties/sunrise-pg-kukatpally-hyderabad → Hyderabad),
 * for pointing somewhere useful when the listing itself is gone. Null for an id link.
 */
export function cityOfListingPath<C extends { id: string; label: string }>(pathname: string | null | undefined, cities: readonly C[]): C | null {
  const slug = /^\/properties\/([a-z0-9]+(?:-[a-z0-9]+)+)(?:\/|$)/.exec(pathname ?? "")?.[1];
  if (!slug) return null;
  const words = `-${slug}-`;
  let found: { city: C; length: number } | null = null;
  for (const city of cities) {
    for (const name of [slugify(city.label), city.id]) {
      // Whole words only, and the longest name wins ("navi-mumbai" over "mumbai").
      if (name && words.includes(`-${name}-`) && name.length > (found?.length ?? 0)) found = { city, length: name.length };
    }
  }
  return found?.city ?? null;
}
