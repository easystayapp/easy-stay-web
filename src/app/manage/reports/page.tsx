"use client";

import { CircleCheck, Clock, Download, ReceiptIndianRupee, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, EmptyState, Segmented } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, EXPENSE_LABEL, Figure, LiveNote, MonthStepper, useLiveRetry } from "@/components/manage/premium-ui";
import { Table, Toolbar, dateIN, monthShort, rupees, td, useWide } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { monthKey, monthLabel } from "@/lib/manage/models";
import { type Expense, monthsOfYear, periodReport, reportCsv } from "@/lib/manage/premium";
import type { Dashboard } from "@/lib/manage/views";

// The three tables share these, so the month, the name and the amount line up down the page. (A month's
// report has no month column in the rent tables: each starts with the tenant.)
const col = { when: "w-[14%]", who: "w-[22%]", amount: "w-[16%]" };
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function Reports() {
  return (
    <PremiumScreen worksOnlyWithPlan title="Reports" description="Rent received, expenses and dues for a month or a year. Download it for your accountant.">
      {(d, locked) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            Reports come from your tenants’ rent and your expenses.
            <span className="mt-5 flex justify-center"><ButtonLink href="/manage/properties" size="sm">Go to properties</ButtonLink></span>
          </EmptyState>
        ) : (
          <Body d={d} locked={locked} />
        )
      }
    </PremiumScreen>
  );
}

function Body({ d, locked }: { d: Dashboard; locked: boolean }) {
  const { tools, scope, scopeKey, now } = useManage();
  const toast = useToast();
  const live = useLiveRetry<Expense[]>((onData, onError) => tools.observeExpenses(scope, onData, onError), `expenses:${scopeKey}`);
  const thisMonth = monthKey(now);
  const thisYear = new Date(now).getFullYear();
  const [span, setSpan] = useState<"month" | "year">("month");
  const [month, setMonth] = useState(thisMonth);
  const [year, setYear] = useState(thisYear);
  const [building, setBuilding] = useState("");
  const name = building ? d.buildings.find((b) => b.building.id === building)?.building.name : d.buildings.length > 1 ? "All properties" : d.buildings[0].building.name;
  const months = span === "month" ? [month] : monthsOfYear(year).filter((m) => m <= thisMonth);
  const title = `${span === "month" ? monthLabel(month) : String(year)} · ${name}`;
  const r = periodReport(d, live.data ?? [], months, now, title, building || null);
  // Rent has been tracked since the earliest tenant was added; an expense can be dated before that.
  const firstYear = Math.min(thisYear, ...d.tenancies.map((t) => new Date(Math.min(t.joinedAt, t.createdAt)).getFullYear()), ...(live.data ?? []).map((x) => new Date(x.date).getFullYear()));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);
  // A row names its month only when the report covers more than one: a month's report would say the same month on every row.
  const year12 = span === "year";

  const download = () => {
    const csv = reportCsv(r, { category: (c) => EXPENSE_LABEL[c], month: monthShort, date: dateIN });
    // The byte-order mark makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `easystay-${span === "month" ? month : year}-${(name ?? "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.csv`;
    // Some phone browsers only download from a link that is in the page, and read the file a moment after the tap.
    a.hidden = true;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Report downloaded: ${a.download}`);
  };

  return (
    <>
      <Toolbar>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Segmented label="Period" options={[["month", "A month"], ["year", "A year"]] as const} value={span} onChange={setSpan} />
          {span === "month" ? (
            <MonthStepper className="max-sm:w-full" month={month} onChange={setMonth} max={thisMonth} min={`${firstYear}01`} />
          ) : (
            <Select aria-label="Year" className="w-28" value={String(year)} onChange={(v) => setYear(Number(v))} options={years.map((y) => [String(y), String(y)] as const)} />
          )}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <BuildingSelect d={d} value={building} onChange={setBuilding} />
          <Button size="sm" className="max-sm:w-full" disabled={locked || live.data === null} onClick={download}><Download aria-hidden /> Download CSV</Button>
        </div>
      </Toolbar>
      <LiveNote live={live} what="the expenses" />

      <section className="admin-card mb-4 rounded-2xl p-5">
        <h2 className="mb-4 text-sm font-bold">{title}</h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          <Figure compact label="Rent received" value={rupees(r.totalIncome)} hint={count(r.income.length, "payment", "payments")} tone="ok" />
          <Figure compact label="Expenses" value={rupees(r.totalExpenses)} hint={count(r.expenses.length, "entry", "entries")} />
          <Figure compact label={r.profit < 0 ? "Loss" : "Profit"} value={rupees(Math.abs(r.profit))} hint="rent received minus expenses" tone={r.profit < 0 ? "brand" : "ink"} />
          <Figure compact label="Rent still due" value={rupees(r.totalDues)} hint={count(r.dues.length, "unpaid month", "unpaid months")} tone={r.totalDues > 0 ? "brand" : "ink"} />
        </dl>
      </section>

      <div className="space-y-4">
        <Section
          title="Rent received"
          icon={CircleCheck}
          tint="#16803c"
          summary={count(r.income.length, "payment", "payments")}
          total={r.totalIncome}
          empty="No rent was marked paid for this period."
          rows={r.income.map((x, i) => (
            <Row key={i} main={x.tenant} amount={x.amount} lines={[x.place, [year12 && `For ${monthShort(x.month)}`, x.paidOn !== null && `marked paid ${dateIN(x.paidOn)}`].filter(Boolean).join(" · ")]} />
          ))}
        >
          <Table head={[...(year12 ? ["Month"] : []), "Tenant", "Room", "Marked paid on", "Amount"]} min="40rem">
            {r.income.map((x, i) => (
              <tr key={i}>
                {year12 && <td className={`${td("first")} ${col.when} whitespace-nowrap`}>{monthShort(x.month)}</td>}
                <td className={`${td(year12 ? "mid" : "first")} ${col.who} font-semibold`}>{x.tenant}</td>
                <td className={`${td()} ${year12 ? "w-[28%]" : "w-[38%]"}`}>{x.place}</td>
                <td className={`${td()} whitespace-nowrap`}>{x.paidOn === null ? "–" : dateIN(x.paidOn)}</td>
                <td className={`${td("last")} ${col.amount} font-semibold whitespace-nowrap tabular-nums`}>{rupees(x.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section
          title="Expenses"
          icon={ReceiptIndianRupee}
          summary={count(r.expenses.length, "entry", "entries")}
          total={r.totalExpenses}
          empty="No expenses in this period."
          rows={r.expenses.map((x, i) => (
            <Row key={i} main={EXPENSE_LABEL[x.category]} amount={x.amount} lines={[[dateIN(x.date), x.place].filter(Boolean).join(" · "), x.note]} />
          ))}
        >
          <Table head={["Date", "Category", "Room", "Note", "Amount"]} min="40rem">
            {r.expenses.map((x, i) => (
              <tr key={i}>
                <td className={`${td("first")} ${col.when} whitespace-nowrap`}>{dateIN(x.date)}</td>
                <td className={`${td()} ${col.who} font-semibold`}>{EXPENSE_LABEL[x.category]}</td>
                <td className={`${td()} w-[20%]`}>{x.place || "–"}</td>
                <td className={td()}>{x.note || "–"}</td>
                <td className={`${td("last")} ${col.amount} font-semibold whitespace-nowrap tabular-nums`}>{rupees(x.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section
          title="Rent still due"
          icon={Clock}
          summary={count(r.dues.length, "unpaid month", "unpaid months")}
          total={r.totalDues}
          empty="Nothing is due for this period."
          rows={r.dues.map((x, i) => (
            <Row key={i} main={x.tenant} amount={x.amount} lines={[x.place, year12 && `For ${monthShort(x.month)}`]} />
          ))}
        >
          <Table head={[...(year12 ? ["Month"] : []), "Tenant", "Room", "Amount"]} min="40rem">
            {r.dues.map((x, i) => (
              <tr key={i}>
                {year12 && <td className={`${td("first")} ${col.when} whitespace-nowrap`}>{monthShort(x.month)}</td>}
                <td className={`${td(year12 ? "mid" : "first")} ${col.who} font-semibold`}>{x.tenant}</td>
                <td className={td()}>{x.place}</td>
                <td className={`${td("last")} ${col.amount} font-semibold whitespace-nowrap tabular-nums`}>{rupees(x.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

/** One part of the report: its table where there is room for it, the same rows as a list on a phone. */
function Section({ title, icon, tint, summary, total, empty, rows, children }: { title: string; icon: LucideIcon; tint?: string; summary: string; total: number; empty: string; rows: React.ReactNode[]; children: React.ReactNode }) {
  // The table from 40rem of room, the list below it: only the one in use is rendered.
  const [box, wide] = useWide(40);
  return (
    <section ref={box} className="admin-card @container rounded-2xl">
      <CardHead
        title={title}
        icon={icon}
        tint={tint}
        right={rows.length > 0 && <span className="text-xs text-muted-2">{summary} · <span className="font-semibold text-ink tabular-nums">{rupees(total)}</span></span>}
      />
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-center text-sm text-muted-2">{empty}</p>
      ) : wide ? (
        children
      ) : (
        <ul className="divide-y divide-ink/[0.07]">{rows}</ul>
      )}
    </section>
  );
}

/** A report row on a phone: who or what and the amount, then the details underneath. */
const Row = ({ main, amount, lines }: { main: string; amount: number; lines: (string | false | null)[] }) => (
  <li className="px-4 py-3 text-sm">
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 font-semibold">{main}</span>
      <span className="shrink-0 font-semibold tabular-nums">{rupees(amount)}</span>
    </div>
    {lines.map((line, i) => (line ? <p key={i} className="text-xs text-muted-2">{line}</p> : null))}
  </li>
);
