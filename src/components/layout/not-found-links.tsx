"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { ButtonLink } from "@/components/ui/button";
import { useCatalog } from "@/hooks/use-catalog";
import { isAdminHost } from "@/lib/domain/hosts";
import { cityOfListingPath } from "@/lib/seo";

const noSubscribe = () => () => {};

/**
 * Ways on from a page that isn't there. On a listing's address the link name says which city it
 * was in, so the first offer is that city's places.
 */
export function NotFoundLinks() {
  const pathname = usePathname();
  const { cities } = useCatalog();
  const city = cityOfListingPath(pathname, cities);
  // The admin console (admin.<domain>, see proxy.ts) shares this page and has none of the public pages.
  const adminHost = useSyncExternalStore(noSubscribe, () => isAdminHost(window.location.hostname), () => false);
  if (adminHost) {
    return (
      <ButtonLink href="/" size="lg">
        Back to the console
      </ButtonLink>
    );
  }
  return (
    <nav aria-label="Where to go next" className="flex w-full flex-col gap-2.5">
      {city && (
        <ButtonLink href={`/pg/${city.id}`} size="lg" block>
          See places in {city.label}
        </ButtonLink>
      )}
      <ButtonLink href="/properties" size="lg" variant={city ? "outline" : "primary"} block>
        Browse all places
      </ButtonLink>
      <ButtonLink href="/search" size="lg" variant="outline" block>
        Search by area
      </ButtonLink>
      <ButtonLink href="/" size="lg" variant="ghost" block>
        Back to EasyStay
      </ButtonLink>
    </nav>
  );
}
