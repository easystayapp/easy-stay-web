"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { EmptyState } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { PosterDesigner } from "@/components/manage/poster-designer";
import { api } from "@/lib/client/api";

export default function ListingPoster() {
  const { id } = useParams<{ id: string }>();
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Print a poster" description="An A4 poster for your gate or notice board. Its QR code opens this listing.">
      <Link href="/manage/listings" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold">
        <ArrowLeft className="size-4" aria-hidden /> My listings
      </Link>
      {isOwner ? <Body id={id} /> : <OwnerOnly title="Listings are the owner’s">Only the owner of a listing can print its poster.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body({ id }: { id: string }) {
  const listings = useLoaded(api.myListings);
  if (!listings.data) return <LoadNote loaded={listings} what="your listing" />;
  const l = listings.data.items.find((x) => x.id === id);
  if (!l) return <EmptyState title="Listing not found">It may have been deleted. Pick another one from My listings.</EmptyState>;
  return <PosterDesigner key={l.id} l={l} />;
}
