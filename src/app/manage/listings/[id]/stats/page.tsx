"use client";

import { ArrowLeft, CalendarClock, Eye, Info, Star } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { CardHead } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { useManage } from "@/components/manage/manage-context";
import { Figure } from "@/components/manage/premium-ui";
import { api } from "@/lib/client/api";
import { LISTING_DAYS, MIN_RATINGS_TO_SHOW } from "@/lib/domain/catalog";
import { parseDayKey } from "@/lib/domain/time";
import type { PropertyStats } from "@/types/api";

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

  return (
    <>
      <section className="admin-card mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl px-5 py-4">
        <div className="min-w-0">
          <Link href={`/properties/${s.id}`} className="block truncate text-base font-bold text-ink">{s.title}</Link>
          <span className="block text-sm text-muted-2">{s.locality}</span>
        </div>
        <ListingStatusPill status={s.status} />
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="admin-card rounded-2xl">
          <CardHead title="Views" icon={Eye} />
          <dl className="grid grid-cols-2 gap-x-6 p-5">
            <Figure label="Total views" value={String(s.totalViews)} tone="brand" hint="Since it was first published" />
            <Figure label="This listing period" value={String(s.periodViews)} hint={`The current ${LISTING_DAYS} days`} />
          </dl>
        </section>
        <section className="admin-card rounded-2xl">
          <CardHead
            title="Listing period"
            icon={CalendarClock}
            right={
              <span className="text-sm font-bold text-brand-dark">
                {s.daysLeft != null ? `${s.daysLeft} ${s.daysLeft === 1 ? "day" : "days"} left` : s.status === "expired" ? "Expired" : "Not live"}
              </span>
            }
          />
          <div className="p-5">
            <div className="h-2.5 overflow-hidden rounded-full bg-ink/[0.08]" role="img" aria-label={s.listingDay ? `Day ${s.listingDay} of ${LISTING_DAYS}` : "Not live"}>
              <div className="h-full rounded-full bg-brand" style={{ width: `${progress}%` }} />
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted-2">
              <span>Day 1 · published</span>
              <span>Day {LISTING_DAYS} · expires</span>
            </div>
          </div>
        </section>
      </div>

      <section className="admin-card my-4 rounded-2xl">
        <CardHead title="Views, last 7 days" icon={Eye} />
        <Week days={s.last7} />
      </section>

      <section className="admin-card mb-4 rounded-2xl">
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
        <dl className="grid grid-cols-3 gap-3 p-5 sm:grid-cols-5">
          {factors.map(([label, v]) => (
            <div key={label} className="admin-well rounded-xl px-2 py-3 text-center">
              <dd className="text-lg font-bold tabular-nums">{rated && v != null ? v.toFixed(1) : "–"}</dd>
              <dt className="text-xs text-muted-2">{label}</dt>
            </div>
          ))}
        </dl>
        <p className="px-5 pb-4 text-xs text-muted-2">Ratings stay with your property across reposts.</p>
      </section>

      <p className="flex max-w-[75ch] gap-2 text-sm text-muted-2">
        <Info className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
        A view is counted when someone opens your property, once per person per day. Who viewed it stays private.
      </p>
    </>
  );
}

/** One measure over seven days: a column per day with its count above, today in the brand colour. */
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
                <span className="text-xs font-bold tabular-nums">{d.count}</span>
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
    </div>
  );
}
