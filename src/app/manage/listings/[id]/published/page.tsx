"use client";

import { PartyPopper } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { Figure } from "@/components/manage/premium-ui";
import { dateIN, rupees } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { PropertyImage } from "@/components/ui/property-image";
import { api } from "@/lib/client/api";

/** Shown right after publishing: the listing is live, when it runs out, and where to go next. */
export default function Published() {
  const { id } = useParams<{ id: string }>();
  const listing = useLoaded(useCallback(() => api.editable(id), [id]));
  const p = listing.data;
  return (
    <AccountScreen title="Listing published" description="Seekers can now find it in search, nearby and category listings.">
      {!p ? (
        <LoadNote loaded={listing} what="this listing" />
      ) : (
        <section className="admin-card mx-auto max-w-xl rounded-2xl p-6 text-center">
          <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-ok-bg text-ok" aria-hidden>
            <PartyPopper className="size-8" />
          </span>
          <h2 className="mt-4 text-xl font-bold tracking-tight">Your property is live</h2>
          <p className="mt-1 text-sm text-muted-2">Seekers can now find it in search, nearby and category listings.</p>

          <div className="admin-well mt-5 flex items-center gap-3 rounded-xl p-3 text-left">
            <PropertyImage src={p.input.photos[0]?.url} alt="" seed={p.id} className="size-14 shrink-0 rounded-xl" iconSize={20} />
            <div className="min-w-0 flex-1 text-sm">
              <span className="block truncate font-bold">{p.input.title}</span>
              <span className="block truncate text-muted-2">{p.input.locality} · {rupees(p.input.rent ?? 0)}/month</span>
            </div>
            <ListingStatusPill status={p.status} blocked={!!p.adminBlockReason} />
          </div>

          {p.publishedAt && p.expiresAt && (
            <dl className="mt-5 grid grid-cols-2 gap-4 text-left">
              <Figure label="Published" value={dateIN(new Date(p.publishedAt).getTime())} />
              <Figure label="Expires" value={dateIN(new Date(p.expiresAt).getTime())} hint="We remind you 3 days and 1 day before" />
            </dl>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <ButtonLink href="/manage/listings" size="sm">Go to my listings</ButtonLink>
            <ButtonLink href={`/properties/${p.id}`} size="sm" variant="neutral">View as seekers see it</ButtonLink>
            <ButtonLink href="/manage/listings/new" size="sm" variant="ghost">Add another listing</ButtonLink>
          </div>
        </section>
      )}
    </AccountScreen>
  );
}
