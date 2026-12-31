"use client";

import { Building2, CircleHelp, MapPin } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { LISTING_STATUS, listingStatusTone } from "@/components/admin/team/labels";
import { CardHead, Pill, useAdminGet } from "@/components/admin/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { ago } from "@/lib/client/admin-api";
import type { AdminListingRow, Count } from "@/types/api";
import { fmtCount } from "./format";

/** Ten rows, in a box about four and a half rows tall, so the half row shows there is more to scroll. */
const SHOWN = 10;

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** The newest listings on EasyStay, in the same list style as the owner requests card. */
export function ListingMix({ total }: { total: Count }) {
  const { data, error, loading } = useAdminGet<{ items: AdminListingRow[] }>(`/properties?limit=${SHOWN}`);
  return <LatestListingsCard total={total} items={data?.items ?? null} error={error} loading={loading} />;
}

/** The card itself, given the listings the search returned. */
export function LatestListingsCard({
  total,
  items,
  error,
  loading,
}: {
  total: Count;
  items: AdminListingRow[] | null;
  error: string | null;
  loading: boolean;
}) {
  return (
    <section className="admin-card rounded-2xl" aria-labelledby="latest-listings-title">
      <CardHead
        icon={Building2}
        title={
          <span className="flex items-center gap-2">
            <span id="latest-listings-title">Latest listings</span>
            {total != null && (
              <span className="rounded-full bg-blush px-2 py-0.5 text-xs font-bold tabular-nums text-brand-dark">
                {fmtCount(total)}
                <span className="sr-only"> listings in all</span>
              </span>
            )}
          </span>
        }
        right={
          <span className="flex shrink-0 items-center gap-2">
            <Link href="/listings" className="text-sm font-semibold">
              See all
            </Link>
            <Popover>
              <PopoverTrigger
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-blush hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                title="About this list"
              >
                <CircleHelp className="size-4" aria-hidden />
                <span className="sr-only">About this list</span>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 gap-1 p-3.5">
                <p className="font-semibold text-ink">Latest listings</p>
                <p className="text-muted-2">
                  The {SHOWN} listings posted or reposted most recently, whatever their status. The number beside the title counts every listing. Open one to
                  see its details or block it.
                </p>
              </PopoverContent>
            </Popover>
          </span>
        }
      />

      {error ? (
        <p role="alert" className="px-4 py-4 text-sm font-semibold text-brand-dark">
          Couldn’t load the listings: {error}
        </p>
      ) : loading && !items ? (
        <div aria-busy className="space-y-3 p-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl bg-surface" />
          ))}
        </div>
      ) : !items || items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-2">No listings yet.</p>
      ) : (
        <div
          role="region"
          tabIndex={0}
          aria-label="Latest listings, scrollable"
          className="max-h-[23rem] overflow-y-auto overscroll-contain rounded-b-2xl px-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
        >
          <ul className="divide-y divide-ink/[0.07]">
            {items.slice(0, SHOWN).map((l) => (
              <ListingRow key={l.id} l={l} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ListingRow({ l }: { l: AdminListingRow }) {
  // A photo that fails to load (deleted, or a host that's down) falls back to the icon.
  const [broken, setBroken] = useState(false);
  const place = [l.locality, l.city].filter(Boolean).join(", ");
  return (
    <li className="flex items-center gap-4 py-3">
      <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-ink/[0.08] bg-surface md:size-14" aria-hidden>
        {l.photo && !broken ? (
          // Photos come from user uploads on any storage host, as on the public site.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={l.photo}
            alt=""
            width={56}
            height={56}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            // An image that failed before the page hydrated fired its error too early for onError.
            ref={(img) => {
              if (img?.complete && img.naturalWidth === 0) setBroken(true);
            }}
            className="size-full object-cover"
          />
        ) : (
          <Building2 className="size-5 text-muted-2" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <Link
          href={`/listings?id=${encodeURIComponent(l.id)}`}
          className="block truncate text-base font-medium text-ink underline decoration-ink/50 underline-offset-4 hover:decoration-ink"
        >
          {l.name}
        </Link>
        <p className="mt-1 flex min-w-0 items-center gap-x-3 text-sm text-muted-2">
          <Pill tone={listingStatusTone(l.status)}>{LISTING_STATUS[l.status] ?? l.status}</Pill>
          {l.adminBlocked && <Pill tone="red">Blocked</Pill>}
          {place && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{place}</span>
            </span>
          )}
          {l.publishedAt && <span className="hidden shrink-0 sm:inline">Posted {ago(l.publishedAt)}</span>}
        </p>
      </div>
      {l.rent != null && (
        <p className="shrink-0 text-right">
          <span className="text-base font-bold tabular-nums text-ink">{rupees(l.rent)}</span>
          <span className="text-xs text-muted-2">/mo</span>
        </p>
      )}
    </li>
  );
}
