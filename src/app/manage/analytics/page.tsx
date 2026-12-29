"use client";

import { Building2, ChartNoAxesCombined, ChevronDown, LockKeyhole, Megaphone, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { useState } from "react";
import { CardHead, EmptyState, Pill } from "@/components/admin/ui";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { MonthChart } from "@/components/manage/month-chart";
import { PlanLocked, PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote, useLiveRetry } from "@/components/manage/premium-ui";
import { Table, Toolbar, dateIN, monthShort, rupees, td, TableOrCards } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { isActive, monthKey, monthLabel, unpaidMonths } from "@/lib/manage/models";
import { type Change, type Expense, analytics, listingInsights, share } from "@/lib/manage/premium";
import { type Dashboard, amountOwed, monthRent } from "@/lib/manage/views";

const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

export default function Analytics() {
  return (
    <PremiumScreen worksOnlyWithPlan title="Analytics" description="Occupancy, rent and profit over the last 12 months, and how your listings do." teaser={(d) => <Teaser d={d} />}>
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
  const live = useLiveRetry<Expense[]>((onData, onError) => tools.observeExpenses(scope, onData, onError), `expenses:${scopeKey}`);
  const [building, setBuilding] = useState("");
  const a = analytics(d, live.data ?? [], now, building || null);
  const year = new Date(now).getFullYear();
  const thisMonth = monthKey(now);
  // Months before the first rent or expense hold nothing, so the chart and the table start where
  // the records do (and show six months at least, so a new account still gets a chart).
  const first = a.months.findIndex((m) => m.expected > 0 || m.collected > 0 || m.expenses > 0);
  const months = a.months.slice(Math.max(0, Math.min(first < 0 ? a.months.length : first, a.months.length - 6)));
  const since = first > 0 ? a.months[first].month : null;
  const range = since ? `since ${monthShort(since)}` : "over 12 months";

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">{since ? `From ${monthLabel(since)}, when your records start, to today.` : "The last 12 months, ending with this one."}</p>
        <BuildingSelect d={d} value={building} onChange={setBuilding} />
      </Toolbar>
      <LiveNote live={live} what="the expenses" />

      <ul className="admin-card mb-3 grid divide-ink/[0.07] rounded-2xl max-sm:divide-y sm:grid-cols-3 sm:divide-x">
        <Rate label="Occupied now" value={percent(a.occupancyNow)} hint={`${a.occupiedNow} of ${a.spacesNow} beds and flats`} bar={a.occupancyNow} />
        <Rate label="Rent paid on time" value={percent(a.onTimeRate)} hint={a.onTimeRate === null ? "no dated payments yet" : `${a.onTime} on time, ${a.late} late`} bar={a.onTimeRate} />
        <Rate label="Rent collected" value={percent(a.collectionRate)} hint={`of the rent due ${range}`} bar={a.collectionRate} />
      </ul>
      <ul className="mb-4 max-sm:admin-card max-sm:divide-y max-sm:divide-ink/[0.07] max-sm:rounded-2xl sm:grid sm:grid-cols-2 sm:gap-3 xl:grid-cols-4">
        <ChangeTile label="Received this month" c={a.collectedVsLastMonth} running />
        <ChangeTile label="Profit this month" c={a.profitVsLastMonth} running />
        <ChangeTile label={`Received in ${year}`} c={a.collectedYearToDate} versus={`the same months of ${year - 1}`} none={`no ${year - 1} figures to compare with`} />
        <ChangeTile label={`Profit in ${year}`} c={a.profitYearToDate} versus={`the same months of ${year - 1}`} none={`no ${year - 1} figures to compare with`} />
      </ul>

      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Rent received and expenses" icon={ChartNoAxesCombined} />
        <div className="px-4 pt-4 pb-3">
          <MonthChart months={months} partial={thisMonth} />
        </div>
        <details className="group @container border-t border-ink/[0.07]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-bold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
            Month by month, in figures
            <ChevronDown className="size-4 text-muted-2 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <TableOrCards
            min={40}
            table={() => (
              <div className="border-t border-ink/[0.07]">
                <Table head={["Month", "Rent due", "Received", "Expenses", "Profit", "Occupied"]} min="40rem">
                  {[...months].reverse().map((m) => (
                    <tr key={m.month}>
                      <td className={`${td("first")} font-semibold whitespace-nowrap`}>
                        {monthShort(m.month)}
                        {m.month === thisMonth && <span className="ml-1.5 text-xs font-normal text-muted-2">so far</span>}
                      </td>
                      <td className={`${td()} tabular-nums`}>{rupees(m.expected)}</td>
                      <td className={`${td()} tabular-nums`}>{rupees(m.collected)}</td>
                      <td className={`${td()} tabular-nums`}>{rupees(m.expenses)}</td>
                      <td className={`${td()} font-semibold tabular-nums`}>{signed(m.profit)}</td>
                      <td className={`${td("last")} tabular-nums`}>{m.occupied} of {m.spaces} ({percent(m.occupancy)})</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
            cards={() => (
              <ul className="divide-y divide-ink/[0.07] border-t border-ink/[0.07] text-sm">
                {[...months].reverse().map((m) => (
                  <li key={m.month} className="px-5 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold">
                        {monthShort(m.month)}
                        {m.month === thisMonth && <span className="ml-1.5 text-xs font-normal text-muted-2">so far</span>}
                      </span>
                      <span className="font-semibold tabular-nums">{m.profit < 0 ? "Loss" : "Profit"} {rupees(Math.abs(m.profit))}</span>
                    </div>
                    <p className="text-xs text-muted-2 tabular-nums">Received {rupees(m.collected)} of {rupees(m.expected)} due · expenses {rupees(m.expenses)}</p>
                    <p className="text-xs text-muted-2 tabular-nums">{m.occupied} of {m.spaces} occupied ({percent(m.occupancy)})</p>
                  </li>
                ))}
              </ul>
            )}
          />
        </details>
      </section>

      {a.perProperty.length > 1 && (
        <section className="admin-card @container mb-4 rounded-2xl">
          <CardHead title="By property" icon={Building2} right={<span className="text-xs text-muted-2">{range}</span>} />
          <TableOrCards
            min={32}
            table={() => (
              <div>
                <Table head={["Property", "Received", "Expenses", "Profit"]} min="32rem">
                  {a.perProperty.map(({ building: b, summary }) => (
                    <tr key={b.id}>
                      <td className={`${td("first")} font-semibold`}>{b.name}</td>
                      <td className={`${td()} tabular-nums`}>{rupees(summary.income)}</td>
                      <td className={`${td()} tabular-nums`}>{rupees(summary.spent)}</td>
                      <td className={`${td("last")} font-semibold tabular-nums`}>{signed(summary.profit)}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
            cards={() => (
              <ul className="divide-y divide-ink/[0.07] text-sm">
                {a.perProperty.map(({ building: b, summary }) => (
                  <li key={b.id} className="px-5 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 font-semibold">{b.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums">{summary.profit < 0 ? "Loss" : "Profit"} {rupees(Math.abs(summary.profit))}</span>
                    </div>
                    <p className="text-xs text-muted-2 tabular-nums">Received {rupees(summary.income)} · expenses {rupees(summary.spent)}</p>
                  </li>
                ))}
              </ul>
            )}
          />
        </section>
      )}

      <Listings d={d} building={building} />
    </>
  );
}

const signed = (v: number) => (v < 0 ? `−${rupees(-v)}` : rupees(v));

/** One of the three shares in the card at the top: the figure, a meter (empty when there is nothing to measure yet) and what it counts. */
function Rate({ label, value, hint, bar }: { label: string; value: string; hint: string; bar: number | null }) {
  return (
    <li className="px-5 py-4">
      <div className="flex items-baseline justify-between gap-3 sm:block">
        <p className="text-sm font-semibold sm:text-xs sm:font-normal sm:text-muted-2">{label}</p>
        <p className="text-xl leading-tight font-bold tracking-tight tabular-nums sm:text-[1.75rem]">{value}</p>
      </div>
      <div className="my-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden>
        <div className="h-full rounded-full bg-ok" style={{ width: `${Math.round(Math.min(1, Math.max(0, bar ?? 0)) * 100)}%` }} />
      </div>
      <p className="text-xs text-muted-2">{hint}</p>
    </li>
  );
}

/** `bar`: 0–1 as a meter under the figure (null = nothing to measure yet); leave it out for a plain count. */
function Tile({ label, value, hint, bar }: { label: string; value: string; hint: string; bar?: number | null }) {
  return (
    <li className="admin-card rounded-2xl p-4">
      <p className="text-xs text-muted-2">{label}</p>
      <p className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">{value}</p>
      {bar === undefined ? (
        <div className="my-2 h-1.5" aria-hidden />
      ) : (
        <div className="my-2 h-1.5 overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden>
          <div className="h-full rounded-full bg-ok" style={{ width: `${Math.round(Math.min(1, Math.max(0, bar ?? 0)) * 100)}%` }} />
        </div>
      )}
      <p className="text-xs text-muted-2">{hint}</p>
    </li>
  );
}

/** What the full page shows, for an owner without a plan: each part by name, and what it tells them. No figures. */
const LOCKED_PARTS = [
  { title: "Rent paid on time", insight: "How many rent payments came in by the due day and how many were late, and the share of the rent due that was collected, over 12 months." },
  { title: "This month and this year, compared", insight: "Rent received and profit, up or down on last month and on the same months of last year." },
  { title: "Rent received and expenses, month by month", insight: "The last 12 months as a chart and a table: rent due, received, expenses, profit after expenses, and how full you were." },
  { title: "By property", insight: "Rent received, expenses and profit of each property over 12 months, most profitable first.", severalProperties: true },
  { title: "How your listings do", insight: "Each listing from seen to moved in: views, contacts, visit requests, visits and move-ins. Feature one listing for 7 days." },
];

/**
 * Without a plan: today's headline numbers, which every account has (the same records the overview
 * and the Rent page count), then what the full analysis holds, by name only. Expenses are not read.
 */
function Teaser({ d }: { d: Dashboard }) {
  const { now } = useManage();
  if (d.buildings.length === 0) return <PlanLocked feature="Analytics" records={false} />;
  const month = monthKey(now);
  const rent = monthRent(d.tenancies, month, now);
  const current = d.tenancies.filter(isActive);
  const unpaid = current.filter((t) => unpaidMonths(t, now).length > 0);
  const owed = unpaid.reduce((sum, t) => sum + amountOwed(t, now), 0);
  const spaces = d.spaces.length;
  const parts = LOCKED_PARTS.filter((p) => !p.severalProperties || d.buildings.length > 1);

  return (
    <>
      <p className="mb-3 text-sm text-muted-2">Today’s numbers, free with every account.</p>
      <ul className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Occupied now" value={percent(spaces === 0 ? null : d.occupied / spaces)} hint={`${d.occupied} of ${spaces} beds and flats`} bar={spaces === 0 ? null : d.occupied / spaces} />
        <Tile label={`Rent received, ${monthLabel(month).split(" ")[0]}`} value={rupees(rent.collected)} hint={`of ${rupees(rent.expected)} due this month`} bar={rent.expected === 0 ? null : rent.collected / rent.expected} />
        <Tile label="Rent still to collect" value={rupees(owed)} hint={unpaid.length === 0 ? "everyone is paid up" : `from ${unpaid.length} ${unpaid.length === 1 ? "tenant" : "tenants"}, earlier months included`} />
        <Tile label="Tenants staying" value={String(current.length)} hint={`${current.length - unpaid.length} paid up, ${unpaid.length} with rent unpaid`} />
      </ul>

      <PlanLocked feature="The full analysis" records={false} />

      <h2 className="mb-3 text-sm font-bold">In the full analysis, with a plan</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {parts.map((p) => (
          <li key={p.title} className="flex gap-3 rounded-2xl border border-dashed border-ink/20 px-4 py-3.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-muted-2" aria-hidden>
              <LockKeyhole className="size-4" />
            </span>
            <span className="min-w-0 text-sm">
              <span className="flex flex-wrap items-center gap-2 font-bold">
                {p.title}
                <Pill>Locked</Pill>
              </span>
              <span className="mt-0.5 block text-muted-2">{p.insight}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * A rupee figure and how it compares: a tile where there is room, a row of one card on a phone.
 * `running` is for the month still going: part of a month against a whole one is neither up nor
 * down, so it shows last month's figure instead of a change.
 */
function ChangeTile({ label, c, versus = "", none = "", running = false }: { label: string; c: Change; versus?: string; none?: string; running?: boolean }) {
  const up = c.rate !== null && c.rate > 0;
  const down = c.rate !== null && c.rate < 0;
  const Icon = down ? TrendingDown : TrendingUp;
  return (
    <li className="p-4 max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-3 max-sm:px-5 sm:admin-card sm:rounded-2xl">
      <p className="text-sm font-semibold max-sm:col-start-1 max-sm:row-start-1 sm:text-xs sm:font-normal sm:text-muted-2">{label}</p>
      <p className="text-xl leading-tight font-bold tracking-tight tabular-nums max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1 sm:text-[1.75rem]">{signed(c.current)}</p>
      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-2 max-sm:col-start-1 max-sm:row-start-2 sm:mt-2">
        {running ? (
          <>so far · {signed(c.previous)} in all of last month</>
        ) : c.rate === null ? (
          none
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
              ["Seen", i.views, null, ""],
              ["Contacted you", i.contacts, share(i.contacts, i.views), "of views"],
              ["Asked to visit", i.visitRequests, share(i.visitRequests, i.views), "of views"],
              ["Visited", i.visited, share(i.visited, i.visitRequests), "of requests"],
              ["Moved in", i.movedIn, share(i.movedIn, i.views), "of views"],
            ] as const;
            return (
              <li key={p.id} className="px-5 py-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 sm:mb-3">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 font-bold">
                    {p.name}
                    {isFeatured ? <Pill tone="amber">Featured until {dateIN(p.featuredUntil)}</Pill> : !live ? <Pill>Not online</Pill> : null}
                  </span>
                  {live && !isFeatured && owns(p) && (
                    <Button size="sm" variant="neutral" disabled={premiumLocked || busy || featured !== null} title={featured ? "One listing can be featured at a time." : undefined} onClick={() => void run(() => tools.featureListing(p.id), "Featured for 7 days: shown first in its locality.")}>
                      <Sparkles aria-hidden /> Feature for 7 days
                    </Button>
                  )}
                </div>
                {/* A row of five where there is room; on a phone, five lines with the count at the end. A share of nothing is left out. */}
                <ol className="grid gap-x-2 max-sm:divide-y max-sm:divide-ink/[0.07] sm:grid-cols-5">
                  {steps.map(([name, count, rate, of]) => (
                    <li key={name} className="flex items-baseline justify-between gap-3 py-1.5 sm:block sm:rounded-xl sm:admin-well sm:px-3 sm:py-2">
                      <span className="text-muted-2 sm:block sm:text-xs">{name}</span>
                      <span className="flex items-baseline gap-2 sm:block">
                        <span className={`tabular-nums max-sm:order-2 sm:block sm:text-lg sm:leading-tight ${count === 0 ? "font-semibold text-muted-2" : "font-bold"}`}>{count}</span>
                        {count > 0 && rate !== null && <span className="text-xs text-muted-2 sm:block sm:text-[11px]">{percent(rate)} {of}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-ink/[0.07] px-5 py-3 text-xs text-muted-2">A featured listing shows first in its locality for 7 days with a Featured tag. One of your listings can be featured at a time.</p>
    </section>
  );
}
