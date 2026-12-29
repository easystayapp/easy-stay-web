"use client";

import { Globe } from "lucide-react";
import { useCallback } from "react";
import { CardHead } from "@/components/admin/ui";
import { useLoaded } from "@/components/manage/account";
import { AssignedQr } from "@/components/manage/assigned-qr";
import { buildingBanner } from "@/components/manage/banner-dialog";
import { useManage } from "@/components/manage/manage-context";
import { CopyLinkButton, WebsiteLinkCard } from "@/components/manage/website-link";
import { api } from "@/lib/client/api";
import type { Building } from "@/lib/manage/models";
import type { BuildingView } from "@/lib/manage/views";

/** The listing a property's link opens: its page shows the property with every room. */
export interface PropertyLink {
  id: string;
  slug: string | null;
}

/**
 * Finds each property's website link: that of one of its rooms that is online now. The readable
 * link name comes from the owner's listings (the server gives it); a caretaker gets the plain
 * link, which opens the same page.
 */
export function usePropertyLink(): (b: BuildingView) => PropertyLink | null {
  const { isOwner } = useManage();
  const load = useCallback(() => (isOwner ? api.myListings() : Promise.resolve(null)), [isOwner]);
  const { data } = useLoaded(load);
  return useCallback(
    (b: BuildingView) => {
      const listing = b.units.find((u) => u.listing?.status === "ACTIVE" && !u.listing.adminBlocked)?.listing;
      if (!listing) return null;
      return { id: listing.id, slug: data?.items.find((l) => l.id === listing.id)?.slug ?? null };
    },
    [data],
  );
}

/** "Copy link" for a property in a list; nothing while no room of it is online. */
export function PropertyLinkButtons({ link, size = "xs" }: { link: PropertyLink | null; size?: "sm" | "xs" }) {
  return link && <CopyLinkButton l={link} size={size} />;
}

/** The property's assigned QR code, large, then its website link and how to put that on Google Maps. */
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
