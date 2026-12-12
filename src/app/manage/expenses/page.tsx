"use client";

import { Plus, ReceiptIndianRupee } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, EmptyState, Field, Segmented, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, EXPENSE_LABEL, Figure, LiveNote } from "@/components/manage/premium-ui";
import { Problem, RowButtons, RupeeField, Table, Toolbar, buildingOptions, dateIN, fromDateInput, rupees, td, toDateInput } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { monthKey, monthLabel, previousMonth, unitName } from "@/lib/manage/models";
import { EXPENSE_CATEGORIES, type Expense, type ExpenseCategory, MAX_EXPENSE_AMOUNT, MAX_EXPENSE_NOTE, expenseInputValid, monthsOfYear, monthsUpTo, profitSummary } from "@/lib/manage/premium";
import type { Dashboard } from "@/lib/manage/views";

type Period = "month" | "last" | "quarter" | "year" | "lastYear" | "all";
const PERIODS = [["month", "This month"], ["last", "Last month"], ["quarter", "3 months"], ["year", "This year"], ["lastYear", "Last year"], ["all", "All time"]] as const;

export default function Expenses() {
  return (
    <PremiumScreen title="Expenses & profit" description="What each property costs you, against the rent it brings in.">
      {(d, locked) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            Expenses belong to a property.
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
  const { busy, run } = useManageAction();
  const live = useLive<Expense[]>((onData, onError) => tools.observeExpenses(scope, onData, onError), `expenses:${scopeKey}`);
  const [period, setPeriod] = useState<Period>("month");
  const [building, setBuilding] = useState("");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);

  const thisMonth = monthKey(now);
  const thisYear = new Date(now).getFullYear();
  const expenses = live.data ?? [];
  // All time: every month that has an expense or a rent payment, so an old entry can always be reached, changed and deleted.
  const everyMonth = () => [...new Set([...expenses.map((e) => monthKey(e.date)), ...d.tenancies.flatMap((t) => Object.keys(t.payments))])].sort();
  const months: string[] = {
    month: () => [thisMonth],
    last: () => [previousMonth(thisMonth)],
    quarter: () => monthsUpTo(thisMonth, 3),
    year: () => monthsOfYear(thisYear).filter((m) => m <= thisMonth),
    lastYear: () => monthsOfYear(thisYear - 1),
    all: everyMonth,
  }[period]();
  const s = profitSummary(d.tenancies, expenses, months, building || null);
  const title = { month: monthLabel(thisMonth), last: monthLabel(previousMonth(thisMonth)), quarter: "Last 3 months", year: `${thisYear} so far`, lastYear: String(thisYear - 1), all: "All time" }[period];
  const categories = EXPENSE_CATEGORIES.filter((c) => (s.byCategory[c] ?? 0) > 0).sort((a, b) => (s.byCategory[b] ?? 0) - (s.byCategory[a] ?? 0));
  const where = (e: Expense) => {
    const b = d.buildings.find((x) => x.building.id === e.buildingId);
    const u = e.unitId ? b?.units.find((x) => x.unit.id === e.unitId) : null;
    return [b?.building.name ?? "Property removed", u ? unitName(u.unit) : null].filter(Boolean).join(" · ");
  };

  return (
    <>
      <Toolbar>
        <Segmented label="Period" options={PERIODS} value={period} onChange={setPeriod} />
        <span className="flex flex-wrap items-center gap-2">
          <BuildingSelect d={d} value={building} onChange={setBuilding} />
          <Button size="sm" disabled={locked} onClick={() => setEditing("new")}><Plus aria-hidden /> Add expense</Button>
        </span>
      </Toolbar>
      <LiveNote live={live} what="the expenses" />

      <section className="admin-card mb-4 rounded-2xl p-5">
        <dl className="grid gap-4 sm:grid-cols-3">
          <Figure label="Rent received" value={rupees(s.income)} hint={title} tone="ok" />
          <Figure label="Spent" value={rupees(s.spent)} hint={`${s.expenses.length} ${s.expenses.length === 1 ? "expense" : "expenses"}`} />
          <Figure label={s.profit < 0 ? "Loss" : "Profit"} value={rupees(Math.abs(s.profit))} hint="rent received minus expenses" tone={s.profit < 0 ? "brand" : "ink"} />
        </dl>
        {categories.length > 0 && (
          <ul className="mt-5 space-y-2 text-sm">
            {categories.map((c) => (
              <li key={c} className="flex items-center gap-3">
                <span className="w-28 shrink-0 text-muted-2">{EXPENSE_LABEL[c]}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden>
                  <span className="block h-full rounded-full bg-coral" style={{ width: `${Math.round(((s.byCategory[c] ?? 0) / s.spent) * 100)}%` }} />
                </span>
                <span className="w-24 shrink-0 text-right font-semibold tabular-nums">{rupees(s.byCategory[c] ?? 0)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-card rounded-2xl">
        <CardHead title="Expenses" icon={ReceiptIndianRupee} right={<span className="text-xs text-muted-2">{title}</span>} />
        {s.expenses.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">{live.data === null ? "Loading…" : "Nothing recorded for this period. Salaries you pay under Staff and services under Inventory are added here for you."}</p>
        ) : (
          <>
            <div className="hidden md:block">
              <Table head={["Day", "What", "Where", "Amount", "Actions"]} min="44rem">
                {s.expenses.map((e) => (
                  <tr key={e.id}>
                    <td className={`${td("first")} whitespace-nowrap`}>{dateIN(e.date)}</td>
                    <td className={td()}>
                      <span className="block font-semibold">{EXPENSE_LABEL[e.category]}</span>
                      {e.note && <span className="block text-xs text-muted-2">{e.note}</span>}
                    </td>
                    <td className={td()}>{where(e)}</td>
                    <td className={`${td()} font-semibold whitespace-nowrap tabular-nums`}>{rupees(e.amount)}</td>
                    <td className={td("last")}>
                      <RowButtons>
                        <Button size="xs" variant="neutral" disabled={locked} onClick={() => setEditing(e)}>Edit</Button>
                        <ConfirmButton size="xs" confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteExpense(e.id), "Expense deleted.")}>Delete</ConfirmButton>
                      </RowButtons>
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
            <ul className="divide-y divide-ink/[0.07] md:hidden">
              {s.expenses.map((e) => (
                <li key={e.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-semibold">{EXPENSE_LABEL[e.category]}</span>
                      <span className="block text-xs text-muted-2">{[dateIN(e.date), where(e), e.note].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(e.amount)}</span>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" disabled={locked} onClick={() => setEditing(e)}>Edit</Button>
                    <ConfirmButton confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteExpense(e.id), "Expense deleted.")}>Delete</ConfirmButton>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {editing && <ExpenseDialog d={d} existing={editing === "new" ? null : editing} startBuilding={building} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Records something paid for a property (or one room of it), or changes it. The property is chosen once, when it is added. */
function ExpenseDialog({ d, existing, startBuilding, onClose }: { d: Dashboard; existing: Expense | null; startBuilding: string; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const [buildingId, setBuildingId] = useState(existing?.buildingId ?? (startBuilding || d.buildings[0].building.id));
  const [unitId, setUnitId] = useState(existing?.unitId ?? "");
  const [category, setCategory] = useState<ExpenseCategory>(existing?.category ?? "MAINTENANCE");
  const [amount, setAmount] = useState<number | null>(existing?.amount ?? null);
  const [date, setDate] = useState(toDateInput(existing?.date ?? now));
  const [note, setNote] = useState(existing?.note ?? "");
  const b = d.buildings.find((x) => x.building.id === buildingId) ?? null;
  const day = fromDateInput(date);
  const input = day && amount !== null ? { unitId: b?.units.some((u) => u.unit.id === unitId) ? unitId : null, category, amount, date: day, note } : null;
  const valid = b !== null && input !== null && expenseInputValid(input, now);
  // Too much or too late is said as it is typed; what is missing, once they try to save.
  const errors = {
    amount: (amount ?? 0) > MAX_EXPENSE_AMOUNT ? `An expense can be at most ${rupees(MAX_EXPENSE_AMOUNT)}.` : checked && !((amount ?? 0) > 0) ? "Enter the amount." : undefined,
    date: day && date > toDateInput(now) ? "That day hasn’t come yet." : day && day.getFullYear() < 2000 ? "Choose a day from 2000 onwards." : checked && !day ? "Choose the day it was paid." : undefined,
  };
  const save = async () => {
    if (!b || !input || !valid) return refuse();
    if (await run(() => tools.saveExpense(b.building, input, existing ?? undefined), existing ? "Expense changed." : "Expense added.")) onClose();
  };
  // With one property, or once it is added, there is nothing to pick: the property is named under the title.
  const pick = existing === null && d.buildings.length > 1;

  const whatField = (
    <Field label="What for">
      <Select value={category} onChange={setCategory} options={EXPENSE_CATEGORIES.map((c) => [c, EXPENSE_LABEL[c]] as const)} />
    </Field>
  );
  const amountField = (
    <Field label="Amount">
      <RupeeField value={amount} onChange={setAmount} placeholder="e.g. 1,500" autoFocus invalid={!!errors.amount} />
      <Problem>{errors.amount}</Problem>
    </Field>
  );
  const roomField = (
    <Field label={b?.building.kind === "FLATS" ? "Flat or room" : "Room"}>
      <Select value={unitId} onChange={setUnitId} options={[["", "Whole property"], ...(b?.units ?? []).map((u) => [u.unit.id, unitName(u.unit)] as const)]} />
    </Field>
  );
  const dateField = (
    <Field label="Paid on">
      <input type="date" className={field} value={date} max={toDateInput(now)} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date || undefined} />
      <Problem>{errors.date}</Problem>
    </Field>
  );
  const noteField = (
    <Field label="Note" optional>
      <input className={field} maxLength={MAX_EXPENSE_NOTE} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Plumber, tap in 102" />
    </Field>
  );

  return (
    <AppDialog open onClose={onClose} title={existing ? "Change the expense" : "Add an expense"} description={pick ? undefined : (b?.building.name ?? "Property removed")} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">{amountField}{whatField}</div>
        {pick ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Property">
                <Select value={buildingId} onChange={(id) => { setBuildingId(id); setUnitId(""); }} options={buildingOptions(d)} />
              </Field>
              {roomField}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">{dateField}{noteField}</div>
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">{roomField}{dateField}</div>
            {noteField}
          </>
        )}
        <DialogActions onClose={onClose} busy={busy}>{existing ? "Save changes" : "Add expense"}</DialogActions>
      </form>
    </AppDialog>
  );
}
