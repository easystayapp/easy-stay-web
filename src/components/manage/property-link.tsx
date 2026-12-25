"use client";

import { Globe, QrCode } from "lucide-react";
import { useCallback } from "react";
import { CardHead } from "@/components/admin/ui";
import { useLoaded } from "@/components/manage/account";
import { useManage } from "@/components/manage/manage-context";
import { CopyLinkButton, WebsiteLinkCard } from "@/components/manage/website-link";
import { ButtonLink } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import type { BuildingView } from "@/lib/manage/views";

/** The listing a property's link and QR code open: its page shows the property with every room. */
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

const posterHref = (l: PropertyLink) => `/manage/listings/${l.id}/poster`;

/** "Copy link" and "QR poster" for a property in a list; nothing while no room of it is online. */
export function PropertyLinkButtons({ link, poster, size = "xs" }: { link: PropertyLink | null; poster: boolean; size?: "sm" | "xs" }) {
  if (!link) return null;
  return (
    <>
      <CopyLinkButton l={link} size={size} />
      {poster && (
        <ButtonLink href={posterHref(link)} size={size} variant="neutral" title="Print an A4 poster with a QR code that opens this property">
          <QrCode aria-hidden /> QR poster
        </ButtonLink>
      )}
    </>
  );
}

/** The property's website link, how to put it on Google Maps, and its QR poster. `poster`: the owner's own property. */
export function PropertyLinkCard({ link, poster }: { link: PropertyLink | null; poster: boolean }) {
  if (!link) {
    return (
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Website link & QR code" icon={Globe} />
        <p className="max-w-[65ch] px-5 py-4 text-sm text-muted-2">
          This property gets its link and QR code when one of its rooms is online. Put a free room online from its page under Rooms & beds.
        </p>
      </section>
    );
  }
  return (
    <WebsiteLinkCard
      l={link}
      title="Website link & QR code"
      className="mb-4"
      actions={
        poster && (
          <ButtonLink href={posterHref(link)} size="sm" variant="neutral" title="Print an A4 poster with a QR code that opens this property">
            <QrCode aria-hidden /> QR poster
          </ButtonLink>
        )
      }
    />
  );
}
