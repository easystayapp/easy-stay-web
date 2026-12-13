"use client";

import { CreditCard } from "lucide-react";
import { useBarTitle } from "@/components/admin/admin-shell";
import { AttentionList } from "@/components/admin/overview/attention-list";
import { CityTable } from "@/components/admin/overview/city-table";
import { FigureList } from "@/components/admin/overview/figure-list";
import { ListingMix } from "@/components/admin/overview/listing-mix";
import { StatCards } from "@/components/admin/overview/stat-cards";
import { TrendChart } from "@/components/admin/overview/trend-chart";
import { ErrorCallout, PageHeader, useAdminGet } from "@/components/admin/ui";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminOverview } from "@/types/api";

const TITLE = "EasyStay today";
const ABOUT = "Every city, every owner, every listing.";

export default function Overview() {
  useBarTitle(TITLE, ABOUT);
  const { data, error } = useAdminGet<AdminOverview>("/overview");

  return (
    <>
      {/* On wider screens the title lives in the top bar; phones keep it here. */}
      <PageHeader className="md:hidden" title={TITLE} description={ABOUT} />

      {error && <ErrorCallout>Couldn’t load the overview: {error}</ErrorCallout>}

      {!data ? (
        !error && <OverviewSkeleton />
      ) : (
        <>
          {/* A server still holding counts from before the chart existed sends no trend. */}
          {data.trend?.length > 0 && <TrendChart trend={data.trend} />}
          <StatCards data={data} />
          <AttentionList attention={data.attention} capped={data.queuesCapped} />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2"><ListingMix total={data.listings.total} /></div>
            <FigureList
              title="Plans"
              icon={CreditCard}
              figures={[
                { label: "Paid plans", value: data.plans.active, hint: "Premium or Multi-user, not yet ended" },
                { label: "Free premium ending", value: data.plans.trialsEndingThisMonth, hint: "This calendar month" },
                { label: "Tenants on the app", value: data.stays.linked, hint: "Current stays linked to a tenant account" },
              ]}
            />
            <div className="lg:col-span-3"><CityTable cities={data.cities} /></div>
          </div>
        </>
      )}
    </>
  );
}

function OverviewSkeleton() {
  return (
    <div aria-busy className="space-y-4">
      <Skeleton className="h-72 rounded-2xl bg-surface" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl bg-surface" />)}</div>
      <Skeleton className="h-48 rounded-2xl bg-surface" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-56 rounded-2xl bg-surface lg:col-span-2" />
        <Skeleton className="h-56 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
