"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AttentionList } from "@/components/admin/overview/attention-list";
import { CityTable } from "@/components/admin/overview/city-table";
import { FigureList } from "@/components/admin/overview/figure-list";
import { fmtTime } from "@/components/admin/overview/format";
import { ListingMix } from "@/components/admin/overview/listing-mix";
import { StatCards } from "@/components/admin/overview/stat-cards";
import { ErrorCallout, PageHeader, useAdminGet } from "@/components/admin/ui";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminOverview } from "@/types/api";

export default function Overview() {
  const [fresh, setFresh] = useState(0);
  const { data, error, loading } = useAdminGet<AdminOverview>(fresh ? `/overview?fresh=1&n=${fresh}` : "/overview");

  return (
    <>
      <PageHeader
        title="EasyStay today"
        description="Every city, every owner, every listing."
        actions={
          <>
            {data && <span className="text-xs text-muted-2">Counted at {fmtTime(data.generatedAt)}</span>}
            <Button size="sm" variant="neutral" disabled={loading} onClick={() => setFresh((n) => n + 1)}>
              <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden />
              {loading ? "Counting" : "Count again"}
            </Button>
          </>
        }
      />

      {error && <ErrorCallout>Couldn’t load the overview: {error}</ErrorCallout>}

      {!data ? (
        !error && <OverviewSkeleton />
      ) : (
        <>
          <StatCards data={data} />
          <AttentionList attention={data.attention} capped={data.queuesCapped} />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2"><ListingMix listings={data.listings} /></div>
            <FigureList
              title="Plans"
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
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-3xl bg-white/45" />)}</div>
      <Skeleton className="h-48 rounded-3xl bg-white/45" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-56 rounded-3xl bg-white/45 lg:col-span-2" />
        <Skeleton className="h-56 rounded-3xl bg-white/45" />
      </div>
    </div>
  );
}
