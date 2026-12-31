"use client";

import { ArrowLeft } from "lucide-react";
import Link from "@/components/ui/link";
import { AccountScreen } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { ListingForm } from "@/components/manage/listing-form";
import { useManage } from "@/components/manage/manage-context";
import { useAuth } from "@/hooks/use-auth";

/** Adds a listing that stands on its own on EasyStay (not a room of a managed property). */
export default function NewListing() {
  const { me } = useAuth();
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Add a listing" description="Advertise a PG, room or flat on EasyStay. It takes about 2 minutes.">
      <Link href="/manage/listings" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold">
        <ArrowLeft className="size-4" aria-hidden /> My listings
      </Link>
      {isOwner && me?.owner ? (
        <>
          <p className="mb-4 max-w-[75ch] text-sm text-muted-2">
            This is for a place you only want to advertise. To keep its rooms, tenants and rent here too, add it under{" "}
            <Link href="/manage/properties/new" className="font-bold">Properties</Link> instead and put its rooms online from there.
          </p>
          <ListingForm existing={null} contactPhone={me.owner.contactPhone} />
        </>
      ) : (
        <OwnerOnly title="Listings are the owner’s">The owner of each place you look after lists it on EasyStay. Put a room online from Rooms & beds.</OwnerOnly>
      )}
    </AccountScreen>
  );
}
