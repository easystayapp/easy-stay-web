"use client";

import { ChartNoAxesCombined, Megaphone, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";
import { CardHead, EmptyState, Pill } from "@/components/admin/ui";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { MonthChart } from "@/components/manage/month-chart";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote } from "@/components/manage/premium-ui";
import { Table, Toolbar, dateIN, monthShort, rupees, td } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { type Change, type Expense, analytics, listingInsights, share } from "@/lib/manage/premium";
import type { Dashboard } from "@/lib/manage/views";

const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

export default function Analytics() {
  return (
    <PremiumScreen worksOnlyWithPlan title="Analytics" description="Occupancy, rent and profit over the last 12 months, and how your listings do.">
      {(d) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            The numbers come from your rooms, tenants and rent.
            <span className="mt-5 flex justify-center"><ButtonLink href="/manage/properties" size="sm">Go to properties</ButtonLink></span>
          </EmptyState>
        ) : (
          <Body d={d} />
        )
      }
    </PremiumScreen>
  );
}

function Body({ d }: { d: Dashboard }) {
  const { tools, scope, scopeKey, now } = useManage();
  const live = useLive<Expense[]>((onData, onError) => tools.observeExpenses(scope, onData, onError), `expenses:${scopeKey}`);
  const [building, setBuilding] = useState("");
  const a = analytics(d, live.data ?? [], now, building || null);
  const year = new Date(now).getFullYear();

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">The last 12 months, ending with this one.</p>
        <BuildingSelect d={d} value={building} onChange={setBuilding} />
      </Toolbar>
      <LiveNote live={live} what="the expenses" />

      <ul className="mb-3 grid gap-3 sm:grid-cols-3">
        <Tile label="Occupied now" value={percent(a.occupancyNow)} hint={`${a.occupiedNow} of ${a.spacesNow} beds and flats`} bar={a.occupancyNow} />
        <Tile label="Rent paid on time" value={percent(a.onTimeRate)} hint={a.onTimeRate === null ? "no dated payments yet" : `${a.onTime} on time, ${a.late} late`} bar={a.onTimeRate} />
        <Tile label="Rent collected" value={percent(a.collectionRate)} hint="of the rent due over 12 months" bar={a.collectionRate} />
      </ul>
      <ul className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <ChangeTile label="Received this month" c={a.collectedVsLastMonth} versus="last month" />
        <ChangeTile label="Profit this month" c={a.profitVsLastMonth} versus="last month" />
        <ChangeTile label={`Received in ${year}`} c={a.collectedYearToDate} versus={`the same months of ${year - 1}`} />
        <ChangeTile label={`Profit in ${year}`} c={a.profitYearToDate} versus={`the same months of ${year - 1}`} />
      </ul>

      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Rent received and expenses" icon={ChartNoAxesCombined} />
        <div className="px-4 pt-4 pb-3">
          <MonthChart months={a.months} />
        </div>
        <details className="border-t border-ink/[0.07]">
          <summary className="cursor-pointer px-4 py-3 text-sm font-bold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">Month by month, as a table</summary>
          <Table head={["Month", "Rent due", "Received", "Expenses", "Profit", "Occupied"]} min="40rem">
            {[...a.months].reverse().map((m) => (
              <tr key={m.month}>
                <td className={`${td("first")} font-semibold whitespace-nowrap`}>{monthShort(m.month)}</td>
                <td className={`${td()} tabular-nums`}>{rupees(m.expected)}</td>
                <td className={`${td()} tabular-nums`}>{rupees(m.collected)}</td>
                <td className={`${td()} tabular-nums`}>{rupees(m.expenses)}</td>
                <td className={`${td()} font-semibold tabular-nums`}>{m.profit < 0 ? `−${rupees(-m.profit)}` : rupees(m.profit)}</td>
                <td className={`${td("last")} tabular-nums`}>{m.occupied} of {m.spaces} ({percent(m.occupancy)})</td>
              </tr>
            ))}
          </Table>
        </details>
      </section>

      {a.perProperty.length > 1 && (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="By property, 12 months" icon={ChartNoAxesCombined} />
          <Table head={["Property", "Received", "Expenses", "Profit"]} min="32rem">
            {a.perProperty.map(({ building: b, summary }) => (
              <tr key={b.id}>
                <td className={`${td("first")} font-semibold`}>{b.name}</td>
                <td className={`${td()} tabular-nums`}>{rupees(summary.income)}</td>
                <td className={`${td()} tabular-nums`}>{rupees(summary.spent)}</td>
                <td className={`${td("last")} font-semibold tabular-nums`}>{summary.profit < 0 ? `−${rupees(-summary.profit)}` : rupees(summary.profit)}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      <Listings d={d} building={building} />
    </>
  );
}

function Tile({ label, value, hint, bar }: { label: string; value: string; hint: string; bar: number | null }) {
  return (
    <li className="admin-card rounded-2xl p-4">
      <p className="text-xs text-muted-2">{label}</p>
      <p className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">{value}</p>
      <div className="my-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden>
        <div className="h-full rounded-full bg-ok" style={{ width: `${Math.round(Math.min(1, Math.max(0, bar ?? 0)) * 100)}%` }} />
      </div>
      <p className="text-xs text-muted-2">{hint}</p>
    </li>
  );
}

function ChangeTile({ label, c, versus }: { label: string; c: Change; versus: string }) {
  const up = c.rate !== null && c.rate > 0;
  const down = c.rate !== null && c.rate < 0;
  const Icon = down ? TrendingDown : TrendingUp;
  return (
    <li className="admin-card rounded-2xl p-4">
      <p className="text-xs text-muted-2">{label}</p>
      <p className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">{c.current < 0 ? `−${rupees(-c.current)}` : rupees(c.current)}</p>
      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-2">
        {c.rate === null ? (
          <>Nothing to compare with {versus}</>
        ) : (
          <>
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold ${up ? "bg-ok-bg text-ok" : down ? "bg-blush-2 text-brand-dark" : "bg-pause-bg text-pause"}`}>
              {c.rate !== 0 && <Icon className="size-3" aria-hidden />}
              {c.rate === 0 ? "Same" : `${up ? "Up" : "Down"} ${Math.abs(Math.round(c.rate * 100))}%`}
            </span>
            on {versus}
          </>
        )}
      </p>
    </li>
  );
}

/** Each listing as a funnel: seen → contacted → asked to visit → visited → moved in. */
function Listings({ d, building }: { d: Dashboard; building: string }) {
  const { visits, tools, now, premiumLocked, owns } = useManage();
  const { busy, run } = useManageAction();
  const units = d.units.filter((u) => u.listing && (!building || u.building.id === building));
  const featured = units.find((u) => u.listing!.featuredUntil > now) ?? null;

  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="How your listings do" icon={Megaphone} right={<span className="text-xs text-muted-2">{units.length}</span>} />
      {units.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-2">Nothing has been put online from these properties yet.</p>
      ) : (
        <ul className="divide-y divide-ink/[0.07] text-sm">
          {units.map((u) => {
            const p = u.listing!;
            const i = listingInsights(p, visits, d.tenancies);
            const live = p.status === "ACTIVE" && !p.adminBlocked;
            const isFeatured = p.featuredUntil > now;
            const steps = [
              ["Seen", i.views, null],
              ["Contacted you", i.contacts, share(i.contacts, i.views)],
              ["Asked to visit", i.visitRequests, share(i.visitRequests, i.views)],
              ["Visited", i.visited, share(i.visited, i.visitRequests)],
              ["Moved in", i.movedIn, share(i.movedIn, i.views)],
            ] as const;
            return (
              <li key={p.id} className="px-4 py-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2 font-bold">
                    {p.name}
                    {isFeatured ? <Pill tone="amber">Featured until {dateIN(p.featuredUntil)}</Pill> : !live ? <Pill>Not online</Pill> : null}
                  </span>
                  {live && !isFeatured && owns(p) && (
                    <Button size="sm" variant="neutral" disabled={premiumLocked || busy || featured !== null} title={featured ? "One listing can be featured at a time." : undefined} onClick={() => void run(() => tools.featureListing(p.id), "Featured for 7 days: shown first in its locality.")}>
                      <Sparkles aria-hidden /> Feature for 7 days
                    </Button>
                  )}
                </div>
                <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {steps.map(([name, count, rate]) => (
                    <li key={name} className="admin-well rounded-xl px-3 py-2">
                      <span className="block text-xs text-muted-2">{name}</span>
                      <span className="block text-lg leading-tight font-bold tabular-nums">{count}</span>
                      {rate !== null && <span className="block text-[11px] text-muted-2">{percent(rate)} {name === "Visited" ? "of requests" : "of views"}</span>}
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">A featured listing shows first in its locality for 7 days with a Featured tag. One of your listings can be featured at a time.</p>
    </section>
  );
}
