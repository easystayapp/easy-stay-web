"use client";

import { CalendarClock, ChartColumn, Download, Hourglass, IndianRupee, Phone, ReceiptIndianRupee, Search, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { Suspense, Fragment, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { CardHead, EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Pill, Segmented, field, useAdminGet, usePaged, useUrlParam } from "@/components/admin/ui";
import { Select } from "@/components/admin/select";
import { PaymentFix } from "@/components/admin/revenue/payment-fix";
import { PLAN_SERIES, RevenueChart, monthLong, monthTotal } from "@/components/admin/revenue/revenue-chart";
import { planName, roleLabel } from "@/components/admin/team/labels";
import { count, dateIN, rupees } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import { csvCell } from "@/lib/manage/premium";
import type { AdminPlanHolder, AdminRevenue, AdminRevenuePayment, AdminRevenueTotal, AdminTrialHolder } from "@/types/api";

const DAY_MS = 86_400_000;
const userHref = (uid: string) => `/users?uid=${encodeURIComponent(uid)}&from=revenue`;
const tierColor = (tier: string) => PLAN_SERIES.find((s) => s.key === (tier === "PREMIUM" ? "premium" : tier === "MULTI" ? "multi" : "other"))!.color;
/** "in 3 days", "today", "5 days ago" for a date, by India-time calendar days. */
function daysFrom(at: number, now: number) {
  const d = Math.round((Math.floor((at + 19_800_000) / DAY_MS) * DAY_MS - Math.floor((now + 19_800_000) / DAY_MS) * DAY_MS) / DAY_MS);
  return d === 0 ? "today" : d === 1 ? "tomorrow" : d === -1 ? "yesterday" : d > 0 ? `in ${d} days` : `${-d} days ago`;
}

/* ------------------------------------------------------------------ figures */

function Figure({ icon: Icon, label, value, note }: { icon: LucideIcon; label: string; value: string; note: string }) {
  return (
    <li className="admin-card flex flex-col rounded-2xl px-4 py-3.5">
      <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-2">
        <Icon className="size-3.5 shrink-0 text-brand" aria-hidden />
        <span className="truncate">{label}</span>
      </span>
      <span className="mt-1 text-[1.5rem] leading-tight font-bold tracking-tight tabular-nums">{value}</span>
      <span className="mt-1 text-xs text-muted-2">{note}</span>
    </li>
  );
}

const paidNote = (t: AdminRevenueTotal) => (t.payments ? `from ${count(t.payments, "payment")}` : "Nothing recorded yet");

function Figures({ r }: { r: AdminRevenue }) {
  const owners = r.active.reduce((a, t) => a + t.owners, 0);
  const monthly = r.active.reduce((a, t) => a + t.monthly, 0);
  return (
    <ul className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Figure icon={IndianRupee} label={`${r.thisMonth.label} so far`} value={rupees(r.thisMonth.total)} note={paidNote(r.thisMonth)} />
      <Figure icon={IndianRupee} label={r.lastMonth.label} value={rupees(r.lastMonth.total)} note={paidNote(r.lastMonth)} />
      <Figure icon={ReceiptIndianRupee} label={`${r.financialYear.label} so far`} value={rupees(r.financialYear.total)} note={paidNote(r.financialYear)} />
      <Figure icon={CalendarClock} label="Paid plans running" value={String(owners)} note={owners ? `worth ${rupees(monthly)} a month` : "No owner has a paid plan"} />
    </ul>
  );
}

/* -------------------------------------------------------------------- chart */

function MonthTable({ r }: { r: AdminRevenue }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-sm">
        <caption className="sr-only">Money received each month by plan</caption>
        <thead>
          <tr className="border-b border-ink/[0.07] text-left text-xs text-muted-2">
            <th scope="col" className="py-2 font-semibold">Month</th>
            <th scope="col" className="py-2 text-right font-semibold">Premium</th>
            <th scope="col" className="py-2 text-right font-semibold">Pro</th>
            {r.months.some((m) => m.other > 0) && <th scope="col" className="py-2 text-right font-semibold">Other</th>}
            <th scope="col" className="py-2 text-right font-semibold">Payments</th>
            <th scope="col" className="py-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/[0.07] tabular-nums">
          {[...r.months].reverse().map((m) => (
            <tr key={m.month}>
              <th scope="row" className="py-1.5 text-left font-semibold">
                {monthLong(m.month)}
                {m.month === r.months.at(-1)?.month && <span className="font-normal text-muted-2">, so far</span>}
              </th>
              <td className="py-1.5 text-right">{rupees(m.premium)}</td>
              <td className="py-1.5 text-right">{rupees(m.multi)}</td>
              {r.months.some((x) => x.other > 0) && <td className="py-1.5 text-right">{rupees(m.other)}</td>}
              <td className="py-1.5 text-right">{m.payments}</td>
              <td className="py-1.5 text-right font-bold">{rupees(monthTotal(m))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChartCard({ r, month, setMonth }: { r: AdminRevenue; month: string | null; setMonth: (m: string | null) => void }) {
  const [table, setTable] = useState(false);
  return (
    <section className="admin-card mb-6 rounded-2xl">
      <CardHead
        icon={ChartColumn}
        title="Money received, last 12 months"
        right={<Button size="xs" variant="ghost" aria-pressed={table} onClick={() => setTable(!table)}>{table ? "Show chart" : "Show as table"}</Button>}
      />
      <div className="p-4">
        <p className="mb-3 text-sm text-muted-2">
          {rupees(r.twelveMonths.total)} from {count(r.twelveMonths.payments, "payment")}, counted on the day each was paid (India time). Click a month to jump to its payments below.
        </p>
        {table ? <MonthTable r={r} /> : <RevenueChart months={r.months} selected={month} onSelect={setMonth} />}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------- plans */

function ActivePlans({ r }: { r: AdminRevenue }) {
  return (
    <section className="admin-card rounded-2xl">
      <CardHead icon={CalendarClock} title="Paid plans running" />
      <ul className="divide-y divide-ink/[0.07]">
        {r.active.map((t) => (
          <li key={t.tier} className="flex items-start gap-3 px-4 py-3.5">
            <span className="mt-1.5 size-2.5 shrink-0 rounded-[3px]" style={{ background: tierColor(t.tier) }} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-bold">{t.label}</span>
                <span className="text-lg font-bold tabular-nums">{count(t.owners, "owner")}</span>
              </p>
              <p className="text-sm text-muted-2">
                {t.owners === 0 ? "Nobody on this plan right now." : <>Worth <span className="font-semibold text-ink tabular-nums">{rupees(t.monthly)}</span> a month, by what each owner last paid.</>}
              </p>
              {(t.unpriced > 0 || t.notStarted > 0) && (
                <p className="mt-1 text-xs text-muted-2">
                  {[t.unpriced > 0 && `${count(t.unpriced, "plan")} with no amount recorded, left out of that figure`, t.notStarted > 0 && `${t.notStarted} still in their free premium: the paid months start when it ends`].filter(Boolean).join(". ")}.
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PhoneLink({ phone }: { phone: string | null }) {
  if (!phone) return null;
  return (
    <a href={`tel:${phone.replace(/\s/g, "")}`} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold">
      <Phone className="size-3" aria-hidden />{formatPhone(phone)}
    </a>
  );
}

function Person({ uid, name, role, children }: { uid: string; name: string; role: string | null; children?: React.ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Link href={userHref(uid)} className="font-bold text-ink">{name || "No name"}</Link>
      {role && !["owner", "admin"].includes(role.toLowerCase()) && <Pill tone={role === "blocked" ? "red" : "gray"}>{roleLabel(role)}</Pill>}
      {children}
    </span>
  );
}

function HolderRow({ h, now, ended }: { h: AdminPlanHolder; now: number; ended: boolean }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
      <div className="min-w-0">
        <Person uid={h.uid} name={h.name} role={h.role}>{h.asked && <Pill tone="blue">Asked for {planName(h.asked)}</Pill>}</Person>
        <p className="mt-0.5 text-muted-2">
          {planName(h.tier)} {ended ? "ended" : "ends"} <span className="font-semibold text-ink">{dateIN(h.activeUntil)}</span> ({daysFrom(h.activeUntil, now)})
          {h.lastAmount !== null && <>. Last paid {rupees(h.lastAmount)}{h.lastMonths ? ` for ${count(h.lastMonths, "month")}` : ""}{h.lastPaidOn ? ` on ${dateIN(h.lastPaidOn)}` : ""}</>}.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <PhoneLink phone={h.phone} />
        <Link href={userHref(h.uid)} className="text-xs font-bold">Record a payment</Link>
      </div>
    </li>
  );
}

function Renewals({ r }: { r: AdminRevenue }) {
  const [tab, setTab] = useState<"ending" | "ended">("ending");
  const rows = tab === "ending" ? r.ending : r.ended;
  return (
    <section className="admin-card rounded-2xl">
      <CardHead icon={CalendarClock} title="Renewals" />
      <div className="px-4 pt-3">
        <Segmented label="Renewals" value={tab} onChange={setTab} options={[["ending", `Ending in 30 days · ${r.ending.length}`], ["ended", `Ended lately · ${r.ended.length}`]]} />
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-2">{tab === "ending" ? "No paid plan ends in the next 30 days." : "No paid plan ended in the last 30 days without being renewed."}</p>
      ) : (
        <ul className="mt-2 divide-y divide-ink/[0.07]">{rows.map((h) => <HolderRow key={h.uid} h={h} now={r.now} ended={tab === "ended"} />)}</ul>
      )}
    </section>
  );
}

function Trials({ r }: { r: AdminRevenue }) {
  return (
    <section className="admin-card rounded-2xl">
      <CardHead icon={Hourglass} title={`Free premium ending · ${r.trials.length}`} />
      {r.trials.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-2">
          No owner’s free premium ends in the next 30 days without a paid plan to follow.
          {r.nextTrialEnd && <> The next one ends on <span className="font-semibold text-ink">{dateIN(r.nextTrialEnd)}</span>.</>}
        </p>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {r.trials.map((t: AdminTrialHolder) => (
            <li key={t.uid} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <div className="min-w-0">
                <Person uid={t.uid} name={t.name} role={t.role}>{t.asked && <Pill tone="blue">Asked for {planName(t.asked)}</Pill>}</Person>
                <p className="mt-0.5 text-muted-2">Ends <span className="font-semibold text-ink">{dateIN(t.trialEndsAt)}</span> ({daysFrom(t.trialEndsAt, r.now)}). No paid plan yet.</p>
              </div>
              <PhoneLink phone={t.phone} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------- ledger */

type Tier = "all" | "PREMIUM" | "MULTI";
/** The section the ledger sits in, and its heading: a month picked on the chart scrolls to one and focuses the other. */
const LEDGER = "ledger";
const LEDGER_TITLE = "ledger-title";
const haystack = (p: AdminRevenuePayment) => `${p.ownerName ?? ""} ${p.ownerPhone ?? ""} ${(p.ownerPhone ?? "").replace(/\D/g, "")} ${p.utr ?? ""} ${p.byName ?? ""}`.toLowerCase();

const status = (p: AdminRevenuePayment) => (p.voided ? "Voided" : p.history.some((h) => h.kind === "correct") ? "Corrected" : "");

function downloadCsv(rows: AdminRevenuePayment[], name: string) {
  const head = ["Paid on", "Owner", "Phone", "Plan", "Months", "Amount (₹)", "UTR", "Active until", "Status", "Last change", "Recorded by", "Recorded on", "Owner ID", "Record ID"];
  const lines = [
    head,
    ...rows.map((p) => [
      dateIN(p.paidOn), p.ownerName ?? "", p.ownerPhone ?? "", planName(p.tier), p.months, p.amount, p.utr ?? "", dateIN(p.activeUntil),
      status(p), p.history.at(-1)?.reason ?? "", p.byName ?? p.by, p.at ? dateIN(p.at) : "", p.uid, p.id,
    ]),
  ];
  const csv = lines.map((l) => l.map(csvCell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Voided and Corrected, next to the amount. */
function Marks({ p }: { p: AdminRevenuePayment }) {
  const s = status(p);
  return s ? <Pill tone={p.voided ? "red" : "amber"}>{s}</Pill> : null;
}

function FixButton({ p, open, onClick }: { p: AdminRevenuePayment; open: boolean; onClick: () => void }) {
  return (
    <Button size="xs" variant="ghost" aria-expanded={open} aria-label={`${open ? "Close" : p.voided ? "Restore" : "Fix"} payment of ${rupees(p.amount)} from ${p.ownerName || "this owner"}`} onClick={onClick}>
      {open ? "Close" : p.voided ? "Restore" : "Fix"}
    </Button>
  );
}

function Ledger({ r, month, setMonth, reload }: { r: AdminRevenue; month: string | null; setMonth: (m: string | null) => void; reload: () => Promise<void> }) {
  // The plan is in the address too (?plan=), beside the month, so a link or a reload shows the same rows.
  const [plan, setTier] = useUrlParam<string>("plan", "all");
  const tier: Tier = plan === "PREMIUM" || plan === "MULTI" ? plan : "all";
  // In the address (?q=), so a person's page can open the ledger already narrowed to them.
  const [filter, setFilter] = useUrlParam<string>("q", "");
  const [open, setOpen] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const q = filter.trim().toLowerCase();
  const monthOf = (p: AdminRevenuePayment) => new Date(p.paidOn + 19_800_000).toISOString().slice(0, 7);
  const rows = r.payments.filter((p) => (!month || monthOf(p) === month) && (tier === "all" || p.tier === tier) && (!q || haystack(p).includes(q)));
  const counted = rows.filter((p) => !p.voided);
  const paged = usePaged(rows, `${month}|${tier}|${q}`);
  const voided = rows.length - counted.length;
  const total = counted.reduce((a, p) => a + p.amount, 0);
  const file = `easystay-plan-payments-${month ?? "last-12-months"}${tier === "all" ? "" : `-${tier.toLowerCase()}`}.csv`;
  const toggle = (id: string) => {
    setFlash(null);
    setOpen(open === id ? null : id);
  };
  const fix = (p: AdminRevenuePayment) => (
    <PaymentFix
      p={p}
      onCancel={() => setOpen(null)}
      onDone={(message) => {
        setOpen(null);
        setFlash(message);
        void reload();
      }}
    />
  );

  return (
    <section id={LEDGER} className="admin-card mb-6 scroll-mt-24 rounded-2xl" aria-labelledby={LEDGER_TITLE}>
      <CardHead
        icon={ReceiptIndianRupee}
        title={<span id={LEDGER_TITLE} tabIndex={-1} className="rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">Payments</span>}
        right={<Button size="xs" variant="neutral" disabled={rows.length === 0} onClick={() => downloadCsv(rows, file)}><Download aria-hidden /> Download CSV</Button>}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-ink/[0.07] px-4 py-3">
        <Select
          aria-label="Month"
          className="w-full sm:w-48"
          value={month ?? ""}
          onChange={(v) => setMonth(v || null)}
          options={[["", "All 12 months"], ...[...r.months].reverse().map((m) => [m.month, monthLong(m.month)] as const)]}
        />
        <Segmented label="Plan" value={tier} onChange={setTier} options={[["all", "All plans"], ["PREMIUM", "Premium"], ["MULTI", "Pro"]]} />
        <label className="relative w-full sm:ml-auto sm:w-64">
          <span className="sr-only">Search payments</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-2" aria-hidden />
          <input className={`${field} pl-9`} type="search" placeholder="Owner, phone or UTR" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
      </div>
      <p className="px-4 pt-3 text-sm text-muted-2" role="status">
        {count(counted.length, "payment")}{month ? ` paid in ${monthLong(month)}` : ""}, <span className="font-semibold text-ink tabular-nums">{rupees(total)}</span> in all.
        {voided > 0 && ` ${voided} voided, not counted.`}
        {r.capped && " Only the latest 5,000 records are shown."}
      </p>
      {flash && <p role="status" className="px-4 pt-1 text-sm font-semibold text-ok">{flash}</p>}
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-2">{r.payments.length === 0 ? "No plan payments were recorded in the last 12 months. They appear here when the team activates a plan." : "No payment matches."}</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-ink/[0.07] md:hidden">
            {paged.rows.map((p) => (
              <li key={p.id} className="px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <Link href={userHref(p.uid)} className="min-w-0 font-bold text-ink">{p.ownerName || "No name"}</Link>
                  <span className={`shrink-0 font-bold tabular-nums ${p.voided ? "text-muted-2 line-through" : ""}`}>{rupees(p.amount)}</span>
                </div>
                <p className="mt-0.5 text-muted-2">
                  {planName(p.tier)} · {count(p.months, "month")} · paid {dateIN(p.paidOn)}{p.amount === 0 && " · given free"}
                </p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <p className="min-w-0 text-xs text-muted-2">
                    {p.utr ? <span className="font-mono">UTR {p.utr}</span> : "No UTR"} · by {p.byName ?? "the team"}
                  </p>
                  <span className="flex shrink-0 items-center gap-1.5"><Marks p={p} /><FixButton p={p} open={open === p.id} onClick={() => toggle(p.id)} /></span>
                </div>
                {open === p.id && <div className="mt-3">{fix(p)}</div>}
              </li>
            ))}
          </ul>
          <div className="mt-2 hidden overflow-x-auto md:block">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead>
                <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
                  <th scope="col" className="px-4 py-2.5 font-semibold">Paid on</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Owner</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Plan</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-semibold">Amount</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">UTR</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Active until</th>
                  <th scope="col" className="px-3 py-2.5 font-semibold">Recorded by</th>
                  <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.07]">
                {paged.rows.map((p) => (
                  <Fragment key={p.id}>
                    <tr className={`align-top ${p.voided ? "text-muted-2" : ""}`}>
                      <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">{dateIN(p.paidOn)}</td>
                      <td className="px-3 py-2.5">
                        <Link href={userHref(p.uid)} className="block font-semibold text-ink">{p.ownerName || "No name"}</Link>
                        {p.ownerPhone && <span className="block text-xs text-muted-2">{formatPhone(p.ownerPhone)}</span>}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="mr-1.5 inline-block size-2 rounded-[2px] align-middle" style={{ background: tierColor(p.tier) }} aria-hidden />
                        {planName(p.tier)} · {count(p.months, "month")}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                        <span className={p.voided ? "line-through" : ""}>{rupees(p.amount)}</span>
                        {p.amount === 0 && <span className="block text-xs font-normal text-muted-2">given free</span>}
                        <span className="mt-1 block empty:hidden"><Marks p={p} /></span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs">{p.utr ?? "—"}</td>
                      <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">{dateIN(p.activeUntil)}</td>
                      <td className="px-3 py-2.5 text-muted-2">{p.byName ?? "—"}</td>
                      <td className="px-4 py-2 text-right"><FixButton p={p} open={open === p.id} onClick={() => toggle(p.id)} /></td>
                    </tr>
                    {open === p.id && (
                      <tr>
                        <td colSpan={8} className="bg-ink/[0.02] px-4 py-3">{fix(p)}</td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} />
        </>
      )}
    </section>
  );
}

/* --------------------------------------------------------------------- page */

export default function Page() {
  // The ledger's search is read from the address, which isn't known while the page is prerendered.
  return (
    <Suspense>
      <Revenue />
    </Suspense>
  );
}

function Revenue() {
  const { data, error, loading, reload } = useAdminGet<AdminRevenue>("/revenue");
  // The month is in the address (?month=2026-12), so a link, a reload or Back shows the same payments.
  const [monthParam, setMonthParam] = useUrlParam<string>("month", "");
  const month = data?.months.some((m) => m.month === monthParam) ? monthParam : null;
  const setMonth = (m: string | null) => setMonthParam(m ?? "");
  // The chart filters a ledger further down the page, often off the screen: picking a month there
  // brings the ledger into view and puts focus on its heading, so the result is seen and read out.
  const pickOnChart = (m: string | null) => {
    setMonth(m);
    if (!m) return;
    requestAnimationFrame(() => {
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(LEDGER)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
      document.getElementById(LEDGER_TITLE)?.focus({ preventScroll: true });
    });
  };
  const empty = useMemo(() => data && data.payments.length === 0 && data.active.every((t) => t.owners === 0) && data.trials.length === 0 && data.ended.length === 0, [data]);
  return (
    <>
      <PageHeader
        title="Payments & revenue"
        description="What owners paid, and whose plan ends soon."
      />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load payments: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={4} />
      ) : data && empty ? (
        <EmptyState title="No plan payments yet">Payments appear here once the team activates a plan for an owner. {data.nextTrialEnd && `The first free premium ends on ${dateIN(data.nextTrialEnd)}.`}</EmptyState>
      ) : data ? (
        <>
          <Figures r={data} />
          <ChartCard r={data} month={month} setMonth={pickOnChart} />
          <div className="mb-6 grid gap-4 xl:grid-cols-3">
            <ActivePlans r={data} />
            <Renewals r={data} />
            <Trials r={data} />
          </div>
          <Ledger r={data} month={month} setMonth={setMonth} reload={reload} />
        </>
      ) : null}
    </>
  );
}
