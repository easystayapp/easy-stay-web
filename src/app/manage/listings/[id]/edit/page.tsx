"use client";

import { ArrowLeft } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { ListingForm } from "@/components/manage/listing-form";
import { useManage } from "@/components/manage/manage-context";
import { api } from "@/lib/client/api";

/** Edits a listing, or finishes and publishes a draft. */
export default function EditListing() {
  const { id } = useParams<{ id: string }>();
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Edit listing" description="Change what seekers see. A draft goes live when you publish it.">
      <Link href="/manage/listings" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold">
        <ArrowLeft className="size-4" aria-hidden /> My listings
      </Link>
      {isOwner ? <Body id={id} /> : <OwnerOnly title="Listings are the owner’s">Only the owner can change a listing.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body({ id }: { id: string }) {
  const listing = useLoaded(useCallback(() => api.editable(id), [id]));
  if (!listing.data) return <LoadNote loaded={listing} what="this listing" />;
  // Keyed by id so the form starts from what is saved for this listing.
  return <ListingForm key={listing.data.id} existing={listing.data} contactPhone={listing.data.contactPhone} />;
}
