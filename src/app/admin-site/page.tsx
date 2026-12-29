"use client";

import { CreditCard } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useBarTitle, useSuperAdmin } from "@/components/admin/admin-shell";
import { AttentionList } from "@/components/admin/overview/attention-list";
import { ControlCentre } from "@/components/admin/overview/control-centre";
import { CityTable } from "@/components/admin/overview/city-table";
import { FigureList } from "@/components/admin/overview/figure-list";
import { ListingMix } from "@/components/admin/overview/listing-mix";
import { StatCards } from "@/components/admin/overview/stat-cards";
import { TrendChart } from "@/components/admin/overview/trend-chart";
import { ErrorCallout, PageHeader, Segmented, useAdminGet } from "@/components/admin/ui";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_OVERVIEW_RANGE, type OverviewRange, parseOverviewRange } from "@/lib/domain/overview";
import type { AdminOverview } from "@/types/api";

const TITLE = "EasyStay today";
const ABOUT = "Every city, every owner, every listing.";

const RANGES = [
  ["7", "7 days"],
  ["28", "28 days"],
  ["90", "90 days"],
] as const;

export default function Overview() {
  useBarTitle(TITLE, ABOUT);
  return (
    <>
      {/* On wider screens the title lives in the top bar; phones keep it here. */}
      <PageHeader className="md:hidden" title={TITLE} description={ABOUT} />
      {/* The range is read from the URL, which isn't known while the page is prerendered. */}
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewBody />
      </Suspense>
    </>
  );
}

/** The range is in the URL (?range=28), so a link or the back button brings the same view back. */
function useRange(): [OverviewRange, (r: OverviewRange) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const range = parseOverviewRange(sp.get("range")) ?? DEFAULT_OVERVIEW_RANGE;
  const set = (r: OverviewRange) => {
    const next = new URLSearchParams(sp);
    if (r === DEFAULT_OVERVIEW_RANGE) next.delete("range");
    else next.set("range", String(r));
    const qs = next.toString();
    router.push(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  return [range, set];
}

function OverviewBody() {
  const [range, setRange] = useRange();
  const superAdmin = useSuperAdmin();
  const { data, error, loading, reload } = useAdminGet<AdminOverview>(`/overview?days=${range}`);
  // Another range's counts stay on screen, dimmed, while this one is counted.
  const switching = !!data && data.days !== range && loading;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Period"
          options={RANGES}
          value={String(range) as (typeof RANGES)[number][0]}
          onChange={(v) => setRange(Number(v) as OverviewRange)}
        />
        <p className="text-xs text-muted-2" aria-live="polite">
          {switching
            ? "Counting…"
            : range > 28
              ? `Active accounts cover the last ${range} days; the charts, the last 13 weeks.`
              : `Active accounts and the charts cover the last ${range} days.`}
        </p>
      </div>

      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the overview: {error}</ErrorCallout>}

      {!data ? (
        !error && <OverviewSkeleton />
      ) : (
        <div aria-busy={switching} className={`transition-opacity ${switching ? "opacity-60" : ""}`}>
          {/* What is waiting comes first: it is why most visits to this page happen. */}
          <AttentionList attention={data.attention} capped={data.queuesCapped} />
          <StatCards data={data} />
          {/* A server still holding counts from before the chart existed sends no trend. */}
          {data.trend?.length > 0 && <TrendChart trend={data.trend} days={data.days ?? 7} bucket={data.bucket ?? "day"} />}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="min-w-0 lg:col-span-2"><ListingMix total={data.listings.total} /></div>
            <FigureList
              title="Plans"
              icon={CreditCard}
              figures={[
                { label: "Paid plans", value: data.plans.active, hint: "Premium or Pro, not yet ended" },
                { label: "Free premium ending", value: data.plans.trialsEndingThisMonth, hint: "This calendar month" },
                { label: "Tenants on the app", value: data.stays.linked, hint: "Current stays linked to a tenant account" },
              ]}
            />
            <div className="min-w-0 lg:col-span-3"><CityTable cities={data.cities} /></div>
          </div>
          <div className="mt-6"><ControlCentre superAdmin={superAdmin} /></div>
        </div>
      )}
    </>
  );
}

function OverviewSkeleton() {
  return (
    <div aria-busy className="space-y-4">
      <Skeleton className="h-48 rounded-2xl bg-surface" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl bg-surface" />)}</div>
      <Skeleton className="h-72 rounded-2xl bg-surface" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-56 rounded-2xl bg-surface lg:col-span-2" />
        <Skeleton className="h-56 rounded-2xl bg-surface" />
      </div>
    </div>
  );
}
