"use client";

import { Plus, ReceiptIndianRupee } from "lucide-react";
import { Fragment, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, EmptyState, Field, Segmented, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, EXPENSE_LABEL, Figure, LiveNote, useLiveRetry } from "@/components/manage/premium-ui";
import { Problem, RupeeField, Table, Toolbar, buildingOptions, dateIN, fromDateInput, rupees, td, toDateInput, TableOrCards } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { monthKey, monthLabel, previousMonth, unitName } from "@/lib/manage/models";
import { EXPENSE_CATEGORIES, type Expense, type ExpenseCategory, MAX_EXPENSE_AMOUNT, MAX_EXPENSE_NOTE, expenseInputValid, monthsOfYear, monthsUpTo, profitSummary } from "@/lib/manage/premium";
import type { Dashboard } from "@/lib/manage/views";
import { DatePicker } from "@/components/ui/date-picker";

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
  const live = useLiveRetry<Expense[]>((onData, onError) => tools.observeExpenses(scope, onData, onError), `expenses:${scopeKey}`);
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
  // Over more than one month the list falls into months, newest first, each with what it cost.
  const grouped = months.length > 1;
  const groups: { month: string; items: Expense[]; total: number }[] = [];
  for (const e of s.expenses) {
    const month = monthKey(e.date);
    const g = groups.find((x) => x.month === month) ?? groups[groups.push({ month, items: [], total: 0 }) - 1];
    g.items.push(e);
    g.total += e.amount;
  }
  const groupLabel = (g: (typeof groups)[number]) => `${monthLabel(g.month)} · ${g.items.length} ${g.items.length === 1 ? "entry" : "entries"} · ${rupees(g.total)}`;

  return (
    <>
      <Toolbar>
        {/* Six periods don't fit across a phone: there they are a dropdown. */}
        <span className="min-w-0 max-w-full max-md:hidden"><Segmented label="Period" options={PERIODS} value={period} onChange={setPeriod} /></span>
        {/* On a phone: period and property side by side, the button under them (beside the period when there is one property). */}
        <span className="grid w-full grid-cols-2 items-center gap-2 md:flex md:w-auto">
          <span className="min-w-0 md:hidden"><Select aria-label="Period" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS} /></span>
          <span className="min-w-0 empty:hidden"><BuildingSelect d={d} value={building} onChange={setBuilding} /></span>
          <Button size="sm" className="justify-self-start" disabled={locked} onClick={() => setEditing("new")}><Plus aria-hidden /> Add expense</Button>
        </span>
      </Toolbar>
      <LiveNote live={live} what="the expenses" />

      <section className="admin-card @container mb-4 rounded-2xl p-5">
        <h2 className="mb-4 text-sm font-bold">{title}</h2>
        {/* Two across on a phone, the result under them; three across from a tablet up. */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
          <Figure compact label="Rent received" value={rupees(s.income)} hint={building ? "at this property" : "at all properties"} tone="ok" />
          <Figure compact label="Spent" value={rupees(s.spent)} hint={`${s.expenses.length} ${s.expenses.length === 1 ? "expense" : "expenses"}`} />
          <Figure compact label={s.profit < 0 ? "Loss" : "Profit"} value={rupees(Math.abs(s.profit))} hint="rent received minus expenses" tone={s.profit < 0 ? "brand" : "ink"} />
        </dl>
        {categories.length > 0 && (
          <div className="mt-5 border-t border-ink/[0.07] pt-4">
            <h3 className="mb-3 text-xs font-bold text-muted-2">Where the money went</h3>
            {/* Biggest first, down the first column and then the second. */}
            <ul className="grid gap-x-8 gap-y-2.5 text-sm @[44rem]:grid-flow-col @[44rem]:grid-cols-2 @[44rem]:grid-rows-[repeat(var(--rows),auto)]" style={{ "--rows": Math.ceil(categories.length / 2) } as React.CSSProperties}>
              {categories.map((c) => {
                const share = Math.round(((s.byCategory[c] ?? 0) / s.spent) * 100);
                return (
                  <li key={c} className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3">
                    <span className="truncate text-muted-2">{EXPENSE_LABEL[c]}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden>
                      <span className="block h-full rounded-full bg-coral" style={{ width: `${Math.max(share, 2)}%` }} />
                    </span>
                    <span className="text-right whitespace-nowrap tabular-nums">
                      <span className="font-semibold">{rupees(s.byCategory[c] ?? 0)}</span>
                      <span className="ml-1.5 inline-block w-9 text-xs text-muted-2">{share}%</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <section className="admin-card rounded-2xl">
        <CardHead title="Expenses" icon={ReceiptIndianRupee} right={<span className="text-xs text-muted-2">{s.expenses.length > 0 ? `${s.expenses.length} ${s.expenses.length === 1 ? "entry" : "entries"}` : title}</span>} />
        {s.expenses.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">{live.data === null ? "Loading…" : "Nothing recorded for this period. Salaries you pay under Staff and services under Inventory are added here for you."}</p>
        ) : (
          <div className="@container">
            <TableOrCards
              min={40}
              table={() => (
                <div>
                  <Table head={["Day", "What", "Where", "Amount", "Actions"]} min="40rem">
                    {groups.map((g) => (
                      <Fragment key={g.month}>
                      {grouped && (
                        <tr className="bg-ink/[0.025]">
                          <th colSpan={5} scope="colgroup" className="px-5 py-2 text-left text-xs font-semibold text-muted-2">{groupLabel(g)}</th>
                        </tr>
                      )}
                      {g.items.map((e) => (
                      <tr key={e.id}>
                        <td className={`${td("first")} whitespace-nowrap`}>{dateIN(e.date)}</td>
                        <td className={td()}>
                          <span className="block font-semibold">{EXPENSE_LABEL[e.category]}</span>
                          {e.note && <span className="block text-xs text-muted-2">{e.note}</span>}
                        </td>
                        <td className={`${td()} text-muted-2`}>{where(e)}</td>
                        <td className={`${td()} font-semibold whitespace-nowrap tabular-nums`}>{rupees(e.amount)}</td>
                        <td className={td("last")}>
                          <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                            <Button size="xs" variant="neutral" disabled={locked} onClick={() => setEditing(e)}>Edit</Button>
                            <ConfirmButton size="xs" confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteExpense(e.id), "Expense deleted.")}>Delete</ConfirmButton>
                          </span>
                        </td>
                      </tr>
                      ))}
                      </Fragment>
                    ))}
                  </Table>
                </div>
              )}
              cards={() => (
                <ul className="divide-y divide-ink/[0.07]">
                  {groups.map((g) => (
                    <Fragment key={g.month}>
                    {grouped && <li className="bg-ink/[0.025] px-4 py-2 text-xs font-semibold text-muted-2">{groupLabel(g)}</li>}
                    {g.items.map((e) => (
                    <li key={e.id} className="px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block font-semibold">{EXPENSE_LABEL[e.category]}</span>
                          {e.note && <span className="block">{e.note}</span>}
                          <span className="block text-xs text-muted-2">{dateIN(e.date)} · {where(e)}</span>
                        </span>
                        <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(e.amount)}</span>
                      </div>
                      <div className="mt-2.5 flex gap-1.5">
                        <Button size="xs" variant="neutral" disabled={locked} onClick={() => setEditing(e)}>Edit</Button>
                        <ConfirmButton size="xs" confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteExpense(e.id), "Expense deleted.")}>Delete</ConfirmButton>
                      </div>
                    </li>
                    ))}
                    </Fragment>
                  ))}
                </ul>
              )}
            />
          </div>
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
      <DatePicker className={field} value={date} max={toDateInput(now)} aria-invalid={!!errors.date || undefined} onChange={setDate} />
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
