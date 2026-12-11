"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AttentionList } from "@/components/admin/overview/attention-list";
import { CityTable } from "@/components/admin/overview/city-table";
import { FigureList } from "@/components/admin/overview/figure-list";
import { fmtTime } from "@/components/admin/overview/format";
import { ListingMix } from "@/components/admin/overview/listing-mix";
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
          <AttentionList attention={data.attention} capped={data.queuesCapped} />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2"><ListingMix listings={data.listings} /></div>
            <FigureList
              title="People"
              figures={[
                { label: "Accounts", value: data.people.users },
                { label: "Approved owners", value: data.people.owners },
                { label: "Signed in this week", value: data.people.signedIn7d },
                { label: "Blocked", value: data.people.blocked },
              ]}
            />
            <div className="lg:col-span-2"><CityTable cities={data.cities} /></div>
            <FigureList
              title="Stays and plans"
              figures={[
                { label: "Current stays", value: data.stays.current, hint: "Tenants owners are managing now" },
                { label: "Tenants on the app", value: data.stays.linked, hint: "Current stays linked to a tenant account" },
                { label: "Paid plans", value: data.plans.active, hint: "Premium or Multi-user, not yet ended" },
                { label: "Free premium ending", value: data.plans.trialsEndingThisMonth, hint: "This calendar month" },
              ]}
            />
          </div>
        </>
      )}
    </>
  );
}

function OverviewSkeleton() {
  return (
    <div aria-busy className="space-y-4">
      <Skeleton className="h-48 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-56 rounded-2xl lg:col-span-2" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    </div>
  );
}
