"use client";

import { AssignedQr } from "@/components/manage/assigned-qr";
import { WebsiteLinkCard } from "@/components/manage/website-link";
import { ArrowLeft, CalendarClock, ExternalLink, Eye, Info, Star } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { CardHead } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { useManage } from "@/components/manage/manage-context";
import { ButtonLink } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import { LISTING_DAYS, MIN_RATINGS_TO_SHOW } from "@/lib/domain/catalog";
import { parseDayKey } from "@/lib/domain/time";
import type { PropertyStats } from "@/types/api";
import { listingPath } from "@/lib/domain/slug";

const dayOf = (key: string, weekday: "short" | "long") => (parseDayKey(key) ?? new Date()).toLocaleDateString("en-IN", { weekday, timeZone: "Asia/Kolkata" });

export default function ListingStats() {
  const { id } = useParams<{ id: string }>();
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Listing statistics" description="How many people opened this listing, and what they rated it.">
      <Link href="/manage/listings" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold">
        <ArrowLeft className="size-4" aria-hidden /> My listings
      </Link>
      {isOwner ? <Body id={id} /> : <OwnerOnly title="Listings are the owner’s">Only the owner sees how a listing is doing.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body({ id }: { id: string }) {
  const stats = useLoaded(useCallback(() => api.stats(id), [id]));
  const s = stats.data;
  if (!s) return <LoadNote loaded={stats} what="this listing’s statistics" />;

  const progress = s.listingDay ? Math.min(100, (s.listingDay / LISTING_DAYS) * 100) : s.status === "expired" ? 100 : 0;
  const rated = s.rating.count >= MIN_RATINGS_TO_SHOW && s.rating.average != null;
  const factors: [string, number | null][] = [
    ["Property", s.factors.property],
    ["Owner", s.factors.owner],
    ["Area", s.factors.environment],
    ["Value", s.factors.value],
    ["Food", s.factors.food],
  ];

  const left = s.daysLeft != null ? `${s.daysLeft} ${s.daysLeft === 1 ? "day" : "days"} left` : s.status === "expired" ? "Expired" : "Not live";
  const week = s.last7.reduce((a, d) => a + d.count, 0);

  return (
    <>
      <section className="admin-card mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl px-5 py-4">
        <div className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <Link href={listingPath(s)} className="truncate text-base font-bold text-ink hover:text-brand-dark">{s.title}</Link>
            <ListingStatusPill status={s.status} />
          </span>
          <span className="block text-sm text-muted-2">{s.locality}</span>
        </div>
        <ButtonLink href={listingPath(s)} size="xs" variant="neutral"><ExternalLink aria-hidden /> View as seekers see it</ButtonLink>
      </section>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        <Tile icon={Eye} label="Total views" value={String(s.totalViews)} hint="Since it was first published" brand />
        <Tile icon={Eye} label="This listing period" value={String(s.periodViews)} hint={`The current ${LISTING_DAYS} days`} />
        <section className="admin-card col-span-2 rounded-2xl p-5 sm:col-span-1">
          <p className="flex items-center gap-2 text-xs text-muted-2"><CalendarClock className="size-3.5 text-brand" aria-hidden /> Listing period</p>
          <p className={`mt-1 text-[1.75rem] leading-tight font-bold tracking-tight ${s.daysLeft != null && s.daysLeft <= 3 ? "text-brand-dark" : "text-ink"}`}>{left}</p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/[0.08]" role="img" aria-label={s.listingDay ? `Day ${s.listingDay} of ${LISTING_DAYS}` : "Not live"}>
            <div className="h-full rounded-full bg-brand" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between text-[11px] text-muted-2">
            <span>Day 1 · published</span>
            <span>Day {LISTING_DAYS} · expires</span>
          </div>
        </section>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <section className="admin-card rounded-2xl">
          <CardHead title="Views, last 7 days" icon={Eye} right={<span className="text-xs text-muted-2 tabular-nums">{week} {week === 1 ? "view" : "views"} this week</span>} />
          <Week days={s.last7} />
        </section>

        <section className="admin-card rounded-2xl">
          <CardHead
            title="Your rating"
            icon={Star}
            right={
              rated ? (
                <span className="text-sm font-bold tabular-nums">
                  ★ {s.rating.average!.toFixed(1)} <span className="font-normal text-muted-2">· {s.rating.count} ratings</span>
                </span>
              ) : (
                <span className="text-xs text-muted-2">{s.rating.count} of {MIN_RATINGS_TO_SHOW} ratings needed</span>
              )
            }
          />
          {rated ? (
            <dl className="grid grid-cols-3 gap-2 p-5 sm:grid-cols-5 lg:grid-cols-3 xl:grid-cols-5">
              {factors.map(([label, v]) => (
                <div key={label} className="admin-well rounded-xl px-2 py-3 text-center">
                  <dd className="text-lg font-bold tabular-nums">{v != null ? v.toFixed(1) : "–"}</dd>
                  <dt className="text-xs text-muted-2">{label}</dt>
                </div>
              ))}
            </dl>
          ) : (
            <div className="p-5">
              <ol className="flex gap-1.5" aria-label={`${s.rating.count} of ${MIN_RATINGS_TO_SHOW} ratings so far`}>
                {Array.from({ length: MIN_RATINGS_TO_SHOW }, (_, i) => (
                  <li key={i} className={`h-2 flex-1 rounded-full ${i < s.rating.count ? "bg-star" : "bg-ink/[0.08]"}`} />
                ))}
              </ol>
              <p className="mt-3 max-w-[50ch] text-sm text-muted-2">
                Your rating, and how people scored the {factors.map(([l]) => l.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " and $1")}, shows here once {MIN_RATINGS_TO_SHOW} people have rated it.
              </p>
            </div>
          )}
          <p className="border-t border-ink/[0.07] px-5 py-3 text-xs text-muted-2">Ratings stay with your property across reposts.</p>
        </section>
      </div>

      <p className="mt-4 flex max-w-[75ch] gap-2 text-sm text-muted-2">
        <Info className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
        A view is counted when someone opens your property, once per person per day. Who viewed it stays private.
      </p>

      <WebsiteLinkCard l={s} title="QR code & website link" className="mt-4 max-w-2xl">
        <AssignedQr kind="listing" id={s.id} banner={{ title: s.title, place: s.locality, headlines: ["Rooms available", "To let"], chips: [], online: s.status === "active" }} />
      </WebsiteLinkCard>
    </>
  );
}

/** One number in a card of its own, with what it counts. */
const Tile = ({ icon: Icon, label, value, hint, brand = false }: { icon: typeof Eye; label: string; value: string; hint: string; brand?: boolean }) => (
  <section className="admin-card rounded-2xl p-5">
    <p className="flex items-center gap-2 text-xs text-muted-2"><Icon className="size-3.5 text-brand" aria-hidden /> {label}</p>
    <p className={`mt-1 text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums ${brand ? "text-brand" : "text-ink"}`}>{value}</p>
    <p className="mt-1 text-xs text-muted-2">{hint}</p>
  </section>
);

/** One measure over seven days: a column per day with its count above, the latest day in the brand colour. */
function Week({ days }: { days: PropertyStats["last7"] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <div className="p-5">
      <ol className="flex h-44 items-stretch gap-2" aria-label="Views per day">
        {days.map((d, i) => {
          const today = i === days.length - 1;
          return (
            <li key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${dayOf(d.date, "long")}: ${d.count} ${d.count === 1 ? "view" : "views"}`}>
              <span className="flex w-full flex-1 flex-col items-center justify-end gap-1 border-b border-ink/20">
                <span className={`text-xs tabular-nums ${d.count === 0 ? "text-muted-2" : "font-bold"}`}>{d.count}</span>
                <span className={`w-full max-w-10 rounded-t-[4px] ${today ? "bg-brand" : "bg-ink/25"}`} style={{ height: `${d.count === 0 ? 0 : Math.max(3, (d.count / max) * 80)}%` }} aria-hidden />
              </span>
              <span className={`text-xs ${today ? "font-bold text-ink" : "text-muted-2"}`}>
                <span aria-hidden>{dayOf(d.date, "short")}</span>
                <span className="sr-only">{dayOf(d.date, "long")}</span>
              </span>
            </li>
          );
        })}
      </ol>
      {/* Views are counted per UTC day, as the app counts them: in India that day turns over at 5:30 am. */}
      <p className="mt-3 text-xs text-muted-2">Each day runs from 5:30 am to 5:30 am.</p>
    </div>
  );
}
