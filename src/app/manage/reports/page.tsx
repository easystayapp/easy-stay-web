"use client";

import { Download, FileDown } from "lucide-react";
import { useState } from "react";
import { CardHead, EmptyState, Segmented } from "@/components/admin/ui";
import { useLive, useManage } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, EXPENSE_LABEL, Figure, LiveNote, MonthStepper } from "@/components/manage/premium-ui";
import { Table, Toolbar, dateIN, monthShort, rupees, td } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { monthKey, monthLabel } from "@/lib/manage/models";
import { type Expense, monthsOfYear, periodReport, reportCsv } from "@/lib/manage/premium";
import type { Dashboard } from "@/lib/manage/views";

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
  const live = useLive<Expense[]>((onData, onError) => tools.observeExpenses(scope, onData, onError), `expenses:${scopeKey}`);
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
  // Rent has been tracked since the earliest tenant was added.
  const firstYear = Math.min(thisYear, ...d.tenancies.map((t) => new Date(Math.min(t.joinedAt, t.createdAt)).getFullYear()));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => thisYear - i);

  const download = () => {
    const csv = reportCsv(r, { category: (c) => EXPENSE_LABEL[c], month: monthShort, date: dateIN });
    // The byte-order mark makes Excel read the file as UTF-8.
    const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `easystay-${span === "month" ? month : year}-${(name ?? "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Toolbar>
        <span className="flex flex-wrap items-center gap-2">
          <Segmented label="Period" options={[["month", "A month"], ["year", "A year"]] as const} value={span} onChange={setSpan} />
          {span === "month" ? (
            <MonthStepper month={month} onChange={setMonth} max={thisMonth} min={`${firstYear}01`} />
          ) : (
            <select aria-label="Year" className="admin-field h-10 rounded-xl px-3 text-sm text-ink" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <BuildingSelect d={d} value={building} onChange={setBuilding} />
          <Button size="sm" disabled={locked || live.data === null} onClick={download}><Download aria-hidden /> Download CSV</Button>
        </span>
      </Toolbar>
      <LiveNote live={live} what="the expenses" />

      <section className="admin-card mb-4 rounded-2xl p-5">
        <h2 className="mb-4 text-sm font-bold">{title}</h2>
        <dl className="grid gap-4 sm:grid-cols-4">
          <Figure label="Rent received" value={rupees(r.totalIncome)} hint={`${r.income.length} ${r.income.length === 1 ? "payment" : "payments"}`} tone="ok" />
          <Figure label="Expenses" value={rupees(r.totalExpenses)} hint={`${r.expenses.length} ${r.expenses.length === 1 ? "entry" : "entries"}`} />
          <Figure label={r.profit < 0 ? "Loss" : "Profit"} value={rupees(Math.abs(r.profit))} tone={r.profit < 0 ? "brand" : "ink"} />
          <Figure label="Rent still due" value={rupees(r.totalDues)} hint={`${r.dues.length} unpaid ${r.dues.length === 1 ? "month" : "months"}`} tone={r.totalDues > 0 ? "brand" : "ink"} />
        </dl>
      </section>

      <div className="space-y-4">
        <Section title="Rent received" count={r.income.length} empty="No rent was marked paid for this period.">
          <Table head={["Month", "Tenant", "Room", "Amount", "Marked paid on"]} min="40rem">
            {r.income.map((x, i) => (
              <tr key={i}>
                <td className={`${td("first")} whitespace-nowrap`}>{monthShort(x.month)}</td>
                <td className={`${td()} font-semibold`}>{x.tenant}</td>
                <td className={td()}>{x.place}</td>
                <td className={`${td()} tabular-nums`}>{rupees(x.amount)}</td>
                <td className={`${td("last")} whitespace-nowrap`}>{x.paidOn === null ? "–" : dateIN(x.paidOn)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Expenses" count={r.expenses.length} empty="No expenses in this period.">
          <Table head={["Date", "Category", "Room", "Note", "Amount"]} min="40rem">
            {r.expenses.map((x, i) => (
              <tr key={i}>
                <td className={`${td("first")} whitespace-nowrap`}>{dateIN(x.date)}</td>
                <td className={`${td()} font-semibold`}>{EXPENSE_LABEL[x.category]}</td>
                <td className={td()}>{x.place || "–"}</td>
                <td className={td()}>{x.note || "–"}</td>
                <td className={`${td("last")} tabular-nums`}>{rupees(x.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
        <Section title="Rent still due" count={r.dues.length} empty="Nothing is due for this period.">
          <Table head={["Month", "Tenant", "Room", "Amount"]} min="32rem">
            {r.dues.map((x, i) => (
              <tr key={i}>
                <td className={`${td("first")} whitespace-nowrap`}>{monthShort(x.month)}</td>
                <td className={`${td()} font-semibold`}>{x.tenant}</td>
                <td className={td()}>{x.place}</td>
                <td className={`${td("last")} tabular-nums`}>{rupees(x.amount)}</td>
              </tr>
            ))}
          </Table>
        </Section>
      </div>
    </>
  );
}

const Section = ({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) => (
  <section className="admin-card rounded-2xl">
    <CardHead title={title} icon={FileDown} right={<span className="text-xs text-muted-2">{count}</span>} />
    {count === 0 ? <p className="px-5 py-6 text-center text-sm text-muted-2">{empty}</p> : children}
  </section>
);
