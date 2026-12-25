"use client";

import { PartyPopper, Printer } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { WebsiteLinkCard } from "@/components/manage/website-link";
import { Figure } from "@/components/manage/premium-ui";
import { dateIN, rupees } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { PropertyImage } from "@/components/ui/property-image";
import { api } from "@/lib/client/api";
import { listingPath } from "@/lib/domain/slug";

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
        <section className="admin-card mx-auto max-w-xl overflow-hidden rounded-2xl text-center">
          <div className="relative">
            <PropertyImage src={p.input.photos[0]?.url} alt="" seed={p.id} className="aspect-[16/7] w-full" iconSize={32} />
            <span className="absolute top-3 right-3"><ListingStatusPill status={p.status} blocked={!!p.adminBlockReason} /></span>
            <span className="absolute -bottom-8 left-1/2 flex size-16 -translate-x-1/2 items-center justify-center rounded-full border-4 border-white bg-ok-bg text-ok shadow-sm" aria-hidden>
              <PartyPopper className="size-7" />
            </span>
          </div>
          <div className="px-6 pt-11 pb-6">
            <h2 className="text-xl font-bold tracking-tight">Your property is live</h2>
            <p className="mt-1 text-sm text-muted-2">Seekers can now find it in search, nearby and category listings.</p>

            <div className="admin-well mt-5 rounded-xl px-4 py-3 text-sm">
              <span className="block truncate font-bold">{p.input.title}</span>
              <span className="block truncate text-muted-2">{p.input.locality} · <span className="font-semibold text-ink tabular-nums">{rupees(p.input.rent ?? 0)}</span> a month</span>
            </div>

            {p.publishedAt && p.expiresAt && (
              <dl className="mt-5 grid grid-cols-2 gap-4 text-left">
                <Figure label="Published" value={dateIN(new Date(p.publishedAt).getTime())} />
                <Figure label="Expires" value={dateIN(new Date(p.expiresAt).getTime())} hint="We remind you 3 days and 1 day before" />
              </dl>
            )}

            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <ButtonLink href="/manage/listings" size="sm">Go to my listings</ButtonLink>
              <ButtonLink href={listingPath(p)} size="sm" variant="neutral">View as seekers see it</ButtonLink>
              <ButtonLink href={`/manage/listings/${p.id}/poster`} size="sm" variant="neutral"><Printer aria-hidden /> Print a poster</ButtonLink>
              <ButtonLink href="/manage/listings/new" size="sm" variant="ghost">Add another listing</ButtonLink>
            </div>
          </div>
        </section>
      )}
      {p && <WebsiteLinkCard l={p} className="mx-auto mt-4 max-w-xl" />}
    </AccountScreen>
  );
}
