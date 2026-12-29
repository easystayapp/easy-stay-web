import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Only the API, and old addresses that do nothing but redirect. The private and utility pages
      // (/profile, /saved, /owner, /login, /welcome, /search, /manage) are NOT listed here on
      // purpose: next.config.ts sends `X-Robots-Tag: noindex` for them, and a crawler that is
      // disallowed never fetches the page, never sees that header, and can still index the bare
      // URL from a link. Letting it fetch is what keeps them out.
      disallow: ["/api/", "/my-listings", "/notifications", "/inbox"],
    },
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
