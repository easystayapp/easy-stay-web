import { BottomNav } from "@/components/layout/bottom-nav";
import { InstallCard } from "@/components/layout/install-app";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { StayProvider } from "@/components/stay/stay-provider";
import { INSTALL_SCRIPT } from "@/lib/client/install";
import { absoluteUrl, jsonLd, SITE_NAME } from "@/lib/seo";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="glass-page flex min-h-dvh flex-col">
      <div aria-hidden className="glass-light" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd([
            { "@context": "https://schema.org", "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/"), logo: absoluteUrl("/brand/logo-mark.png") },
            {
              "@context": "https://schema.org",
              "@type": "WebSite",
              name: SITE_NAME,
              url: absoluteUrl("/"),
              potentialAction: { "@type": "SearchAction", target: absoluteUrl("/properties?q={search_term_string}"), "query-input": "required name=search_term_string" },
            },
          ]),
        }}
      />
      <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
      {/* The header and the bottom bar need to know whether the person lives somewhere (My Stay, Rent). */}
      <StayProvider>
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
        <InstallCard />
        <BottomNav />
      </StayProvider>
    </div>
  );
}
