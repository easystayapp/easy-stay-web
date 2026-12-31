"use client";

import { PartyPopper } from "lucide-react";
import type { ListingStatus } from "@/lib/domain/types";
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

/** What the page says for a listing seekers can't find: this address stays open after a listing expires, is paused or is blocked. */
const NOT_LIVE: Record<Exclude<ListingStatus, "active">, { title: string; text: string }> = {
  draft: { title: "This listing is still a draft", text: "It isn’t published yet. Open it to finish it and publish." },
  expired: { title: "This listing has expired", text: "Seekers can’t find it now. Repost it from your listings to show it again." },
  paused: { title: "This listing is paused", text: "Seekers can’t find it until you resume it from your listings." },
  rented: { title: "This listing is marked as rented", text: "Seekers can’t find it now. Repost it from your listings when it is free again." },
};

/** Shown right after publishing: the listing is live, when it runs out, and where to go next. If it isn't live (any more), it says where it stands instead. */
export default function Published() {
  const { id } = useParams<{ id: string }>();
  const listing = useLoaded(useCallback(() => api.editable(id), [id]));
  const p = listing.data;
  const blocked = p?.adminBlockReason ?? null;
  const live = !!p && p.status === "active" && !blocked;
  // The real state, never "live" for a listing that isn't.
  const state = !p || live ? null : blocked ? { title: "This listing is blocked by EasyStay", text: `${blocked}. It stays hidden from seekers until that is lifted.` } : NOT_LIVE[p.status as Exclude<ListingStatus, "active">];
  return (
    <AccountScreen title={state ? "Listing" : "Listing published"} description={state ? state.text : p ? "Seekers can now find it in search, nearby and category listings." : undefined}>
      {!p ? (
        <LoadNote loaded={listing} what="this listing" />
      ) : (
        <section className="admin-card mx-auto max-w-xl overflow-hidden rounded-2xl text-center">
          <div className="relative">
            <PropertyImage src={p.input.photos[0]?.url} alt="" seed={p.id} className="aspect-[16/7] w-full" iconSize={32} sizes="(max-width: 767px) 100vw, 768px" />
            <span className="absolute top-3 right-3"><ListingStatusPill status={p.status} blocked={!!p.adminBlockReason} /></span>
            {!state && (
              <span className="absolute -bottom-8 left-1/2 flex size-16 -translate-x-1/2 items-center justify-center rounded-full border-4 border-white bg-ok-bg text-ok shadow-sm" aria-hidden>
                <PartyPopper className="size-7" />
              </span>
            )}
          </div>
          <div className={`px-6 pb-6 ${state ? "pt-6" : "pt-11"}`}>
            <h2 className="text-xl font-bold tracking-tight">{state ? state.title : "Your property is live"}</h2>
            <p className="mt-1 text-sm text-muted-2">{state ? state.text : "Seekers can now find it in search, nearby and category listings."}</p>

            <div className="admin-well mt-5 rounded-xl px-4 py-3 text-sm">
              <span className="block truncate font-bold">{p.input.title}</span>
              <span className="block truncate text-muted-2">{p.input.locality} · <span className="font-semibold text-ink tabular-nums">{rupees(p.input.rent ?? 0)}</span> a month</span>
            </div>

            {p.publishedAt && (
              <dl className="mt-5 grid grid-cols-2 gap-4 text-left">
                <Figure label="Published" value={dateIN(new Date(p.publishedAt).getTime())} />
                <Figure label={p.status === "expired" ? "Expired" : "Expires"} value={p.expiresAt ? dateIN(new Date(p.expiresAt).getTime()) : "Never"} hint={live ? (p.expiresAt ? "We remind you 3 days and 1 day before" : "Online until you take it off") : undefined} />
              </dl>
            )}

            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <ButtonLink href="/manage/listings" size="sm">Go to my listings</ButtonLink>
              {live ? (
                <ButtonLink href={listingPath(p)} size="sm" variant="neutral">View as seekers see it</ButtonLink>
              ) : (
                <ButtonLink href={`/manage/listings/${p.id}/edit`} size="sm" variant="neutral">Open the listing</ButtonLink>
              )}
              <ButtonLink href="/manage/listings/new" size="sm" variant="ghost">Add another listing</ButtonLink>
            </div>
          </div>
        </section>
      )}
      {p && <WebsiteLinkCard l={p} className="mx-auto mt-4 max-w-xl" />}
    </AccountScreen>
  );
}
