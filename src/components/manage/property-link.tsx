"use client";

import { Globe } from "lucide-react";
import { useCallback } from "react";
import { CardHead } from "@/components/admin/ui";
import { useLoaded } from "@/components/manage/account";
import { AssignedQr } from "@/components/manage/assigned-qr";
import { buildingBanner } from "@/components/manage/banner-maker";
import { CopyLinkButton, WebsiteLinkCard } from "@/components/manage/website-link";
import { api } from "@/lib/client/api";
import type { Building } from "@/lib/manage/models";
import type { BuildingView } from "@/lib/manage/views";

/** A property's website link: its own name, or until that is known one of its rooms' ids (same page). */
export interface PropertyLink {
  id: string;
  slug: string | null;
}

/**
 * Finds each property's website link, while one of its rooms is online: the property's name and
 * place, never a room. It opens whichever room is online, on a page that shows them all.
 */
export function usePropertyLink(): (b: BuildingView) => PropertyLink | null {
  const { data } = useLoaded(api.propertyLinks);
  return useCallback(
    (b: BuildingView) => {
      const listing = b.units.find((u) => u.listing?.status === "ACTIVE" && !u.listing.adminBlocked)?.listing;
      if (!listing) return null;
      return { id: listing.id, slug: data?.slugs[b.building.id] ?? null };
    },
    [data],
  );
}

/** "Copy link" for a property in a list; nothing while no room of it is online. */
export function PropertyLinkButtons({ link, size = "xs" }: { link: PropertyLink | null; size?: "sm" | "xs" }) {
  return link && <CopyLinkButton l={link} size={size} />;
}

/** A banner with the property's assigned QR code, then its website link and how to put that on Google Maps. */
export function PropertyLinkCard({ building, link }: { building: Building; link: PropertyLink | null }) {
  const qr = <AssignedQr kind="building" id={building.id} banner={buildingBanner(building, link !== null)} />;
  if (link) return <WebsiteLinkCard l={link} title="QR code & website link" className="mb-4">{qr}</WebsiteLinkCard>;
  return (
    <section className="admin-card mb-4 rounded-2xl">
      <CardHead title="QR code & website link" icon={Globe} />
      <div className="space-y-3 p-4">
        {qr}
        <p className="mx-auto max-w-[65ch] text-center text-sm text-muted-2">
          The website link shows here when one of its rooms is online. Put a free room online from its page under Rooms & beds.
        </p>
      </div>
    </section>
  );
}
