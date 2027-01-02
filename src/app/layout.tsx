import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import { EMPTY_CATALOG } from "@/components/providers/catalog-provider";
import { Providers } from "@/components/providers/providers";
import type { Catalog } from "@/lib/domain/content";
import { getRepositories } from "@/lib/server/repositories";
import { getCatalog } from "@/lib/server/services/content";
import { DEFAULT_DESCRIPTION, SITE_NAME, SITE_TAGLINE, siteUrl } from "@/lib/seo";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: `${SITE_NAME} — ${SITE_TAGLINE}`, template: `%s · ${SITE_NAME}` },
  description: DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  // Icons come from src/app/favicon.ico, icon.png and apple-icon.png (square, generated from the logo).
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_IN",
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: DEFAULT_DESCRIPTION,
    images: [{ url: "/brand/logo-full.png", alt: SITE_NAME }],
  },
  twitter: { card: "summary_large_image", title: `${SITE_NAME} — ${SITE_TAGLINE}`, description: DEFAULT_DESCRIPTION, images: ["/brand/logo-full.png"] },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
};

export const viewport: Viewport = {
  themeColor: "#D62843",
  width: "device-width",
  initialScale: 1,
  // The page reaches the screen's edges, so env(safe-area-inset-*) has real values: without this they
  // are all 0 and the bottom bars sit under the iPhone's home indicator.
  viewportFit: "cover",
};

/**
 * A route is regenerated as often as the lowest `revalidate` among its layouts and page, so a
 * minute here made every page a one-minute page, whatever it asked for (city pages and guides
 * ask for ten). The catalog this layout loads doesn't need it: it is read through the shared
 * cache under the `catalog` tag, and an edit expires that tag, and with it every page rendered
 * from it, at once (src/lib/server/cache.ts). This hour is only the cap for when that cache is
 * off (CACHE=off) or an expiry is lost; it is the catalog cache's own fallback lifetime.
 */
export const revalidate = 3600;

async function loadCatalog(): Promise<Catalog> {
  try {
    return await getCatalog(await getRepositories());
  } catch (err) {
    console.error("[easystay] Could not load content from the database", err);
    return EMPTY_CATALOG;
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const catalog = await loadCatalog();
  return (
    <html lang="en-IN" data-scroll-behavior="smooth" className={`${jakarta.variable} font-sans`}>
      <body>
        <Providers catalog={catalog}>{children}</Providers>
      </body>
    </html>
  );
}
