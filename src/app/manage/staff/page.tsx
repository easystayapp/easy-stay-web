"use client";

import { ContactRound, Plus } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { ConfirmButton, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote, ROLE_LABEL } from "@/components/manage/premium-ui";
import { Problem, RowButtons, RupeeField, Table, Toolbar, buildingOptions, dateIN, fromDateInput, monthShort, phoneHref, rupees, td, toDateInput } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { MAX_SALARY, STAFF_ROLES, type Staff, type StaffRole, advanceDue, salaryPayment, staffInputValid, staffMonths } from "@/lib/manage/premium";
import type { Dashboard } from "@/lib/manage/views";

export default function StaffPage() {
  return (
    <PremiumScreen title="Staff" description="Cooks, cleaners and guards: their salary, month by month, and advances.">
      {(d, locked) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            Staff work at a property.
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
  const { tools, scope, scopeKey } = useManage();
  const live = useLive<Staff[]>((onData, onError) => tools.observeStaff(scope, onData, onError), `staff:${scopeKey}`);
  const [building, setBuilding] = useState("");
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [advance, setAdvance] = useState<Staff | null>(null);
  // By id, so the open history follows the live data as months are marked paid.
  const [historyId, setHistoryId] = useState<string | null>(null);
  const all = (live.data ?? []).filter((s) => !building || s.buildingId === building).sort((a, b) => Number(a.leftAt !== null) - Number(b.leftAt !== null) || a.name.localeCompare(b.name));
  const monthly = all.filter((s) => s.leftAt === null).reduce((sum, s) => sum + s.salary, 0);
  const placeOf = (s: Staff) => d.buildings.find((b) => b.building.id === s.buildingId)?.building.name ?? "Property removed";
  const history = all.find((s) => s.id === historyId) ?? null;

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">
          {all.filter((s) => s.leftAt === null).length} working · <span className="font-semibold text-ink tabular-nums">{rupees(monthly)}</span> a month in salaries
        </p>
        <span className="flex flex-wrap items-center gap-2">
          <BuildingSelect d={d} value={building} onChange={setBuilding} />
          <Button size="sm" disabled={locked} onClick={() => setEditing("new")}><Plus aria-hidden /> Add staff</Button>
        </span>
      </Toolbar>
      <LiveNote live={live} what="your staff" />
      {live.data !== null && all.length === 0 && <EmptyState title="No staff yet">Add the people who work at your property. Each salary you mark paid also shows under Expenses.</EmptyState>}

      {/* A table where there is room for one; a card per person on a phone or a narrow column. */}
      <div className="@container">
        {all.length > 0 && (
          <section className="admin-card hidden overflow-hidden rounded-2xl @[42rem]:block">
            <Table head={["Name", "Property", "Salary", "Salary due", "Actions"]} min="42rem">
              {all.map((s) => (
                <StaffRow key={s.id} s={s} locked={locked} place={placeOf(s)} onEdit={() => setEditing(s)} onAdvance={() => setAdvance(s)} onHistory={() => setHistoryId(s.id)} />
              ))}
            </Table>
          </section>
        )}
        <div className="grid gap-4 @[42rem]:hidden">
          {all.map((s) => (
            <StaffCard key={s.id} s={s} locked={locked} place={placeOf(s)} onEdit={() => setEditing(s)} onAdvance={() => setAdvance(s)} />
          ))}
        </div>
      </div>

      {editing && <StaffDialog d={d} existing={editing === "new" ? null : editing} startBuilding={building} onClose={() => setEditing(null)} />}
      {advance && <AdvanceDialog s={advance} onClose={() => setAdvance(null)} />}
      {history && <HistoryDialog s={history} locked={locked} onClose={() => setHistoryId(null)} />}
    </>
  );
}

/** One person as a table row: who, where, the salary, what is owed, and everything that can be done. */
function StaffRow({ s, place, locked, onEdit, onAdvance, onHistory }: { s: Staff; place: string; locked: boolean; onEdit: () => void; onAdvance: () => void; onHistory: () => void }) {
  const { tools, now, owns } = useManage();
  const { busy, run } = useManageAction();
  const unpaid = staffMonths(s, now, 6).filter((m) => !s.paid[m]);
  const oldest = unpaid.reduce<string | null>((a, m) => (a === null || m < a ? m : a), null);
  const due = advanceDue(s);
  const working = s.leftAt === null;
  return (
    <tr>
      <td className={td("first")}>
        <span className="flex flex-wrap items-center gap-2 font-bold">
          {s.name}
          <Pill>{ROLE_LABEL[s.role]}</Pill>
          {!working && <Pill tone="amber">Left {dateIN(s.leftAt!)}</Pill>}
        </span>
        {s.phone ? <a href={phoneHref(s.phone)} className="text-xs font-semibold whitespace-nowrap">{s.phone}</a> : <span className="text-xs text-muted-2">No phone</span>}
      </td>
      <td className={td()}>
        {place}
        <span className="block text-xs text-muted-2">since {dateIN(s.joinedAt)}</span>
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        <span className="block font-semibold tabular-nums">{rupees(s.salary)}</span>
        {due > 0 && <span className="block text-xs text-warn">{rupees(due)} advance to recover</span>}
      </td>
      <td className={td()}>
        {oldest === null ? (
          <Pill tone="green">Paid up</Pill>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <Pill tone={unpaid.length > 1 ? "red" : "amber"}>{unpaid.length > 1 ? `${unpaid.length} months unpaid` : `${monthShort(oldest)} unpaid`}</Pill>
            <Button size="xs" variant="soft" disabled={locked} loading={busy} onClick={() => void run(() => tools.paySalary(s, oldest), `${monthShort(oldest)} salary marked paid.`)}>
              Mark {monthShort(oldest).split(" ")[0]} paid
            </Button>
          </span>
        )}
      </td>
      <td className={td("last")}>
        <RowButtons>
          <Button size="xs" variant="neutral" onClick={onHistory}>History</Button>
          <Button size="xs" variant="neutral" disabled={locked} onClick={onAdvance}>Advance</Button>
          <Button size="xs" variant="neutral" disabled={locked} onClick={onEdit}>Edit</Button>
          <Button size="xs" variant="neutral" disabled={locked || busy} onClick={() => void run(() => tools.setStaffLeft(s, working ? new Date(now) : null), working ? `${s.name} marked as left today.` : `${s.name} is back.`)}>
            {working ? "Stopped working" : "Back at work"}
          </Button>
          {owns(s) && <ConfirmButton size="xs" confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteStaff(s.id), "Deleted. Their salaries stay under Expenses.")}>Delete</ConfirmButton>}
        </RowButtons>
      </td>
    </tr>
  );
}

/** The last six months of one person's salary, each to mark paid or take back. */
function HistoryDialog({ s, locked, onClose }: { s: Staff; locked: boolean; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  return (
    <AppDialog open onClose={onClose} title={`${s.name}’s salary`} description={`${rupees(s.salary)} a month`} wide>
      <div className="mt-4 overflow-hidden rounded-xl border border-ink/[0.08]">
        <Table head={["Month", "Paid", "Actions"]} min="0">
          {staffMonths(s, now, 6).map((m) => {
            const p = s.paid[m];
            return (
              <tr key={m}>
                <td className={`${td("first")} font-semibold whitespace-nowrap`}>{monthShort(m)}</td>
                <td className={td()}>
                  {p ? (
                    <>
                      <span className="font-semibold tabular-nums">{rupees(p.amount)}</span>
                      <span className="block text-xs text-muted-2">on {dateIN(p.at)}{p.recovered > 0 ? ` · ${rupees(p.recovered)} of advance recovered` : ""}</span>
                    </>
                  ) : (
                    <Pill tone="amber">Not paid</Pill>
                  )}
                </td>
                <td className={`${td("last")} text-right`}>
                  {p ? (
                    <Button size="xs" variant="neutral" disabled={locked || busy} onClick={() => void run(() => tools.unpaySalary(s, m), "Payment taken back.")}>Undo</Button>
                  ) : (
                    <Button size="xs" variant="soft" disabled={locked} loading={busy} onClick={() => void run(() => tools.paySalary(s, m), `${monthShort(m)} salary marked paid.`)}>Mark paid</Button>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      </div>
    </AppDialog>
  );
}

function StaffCard({ s, place, locked, onEdit, onAdvance }: { s: Staff; place: string; locked: boolean; onEdit: () => void; onAdvance: () => void }) {
  const { tools, now, owns } = useManage();
  const { busy, run } = useManageAction();
  const months = staffMonths(s, now, 6);
  const due = advanceDue(s);
  const next = salaryPayment(s, now);
  const working = s.leftAt === null;

  return (
    <section className="admin-card rounded-2xl">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/[0.07] px-4 py-3">
        <span className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink" aria-hidden><ContactRound className="size-4" /></span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 font-bold">
              {s.name}
              <Pill>{ROLE_LABEL[s.role]}</Pill>
              {!working && <Pill tone="amber">Left {dateIN(s.leftAt!)}</Pill>}
            </span>
            <span className="block text-xs text-muted-2">
              {place} · since {dateIN(s.joinedAt)}
              {s.phone && <> · <a href={phoneHref(s.phone)} className="font-semibold">{s.phone}</a></>}
            </span>
          </span>
        </span>
        <span className="text-right">
          <span className="block font-bold tabular-nums">{rupees(s.salary)}</span>
          <span className="block text-xs text-muted-2">a month</span>
        </span>
      </header>

      {due > 0 && (
        <p className="border-b border-ink/[0.07] bg-warn-bg px-4 py-2 text-xs text-warn">
          Advance still to recover: <strong className="tabular-nums">{rupees(due)}</strong>. The next salary pays {rupees(next.amount)} in hand.
        </p>
      )}

      <ul className="divide-y divide-ink/[0.07] text-sm">
        {months.map((m) => {
          const p = s.paid[m];
          return (
            <li key={m} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <span>
                <span className="font-semibold">{monthShort(m)}</span>
                {p && <span className="ml-2 text-xs text-muted-2">{rupees(p.amount)} paid {dateIN(p.at)}{p.recovered > 0 ? ` · ${rupees(p.recovered)} of advance recovered` : ""}</span>}
              </span>
              {p ? (
                <span className="flex items-center gap-2">
                  <Pill tone="green">Paid</Pill>
                  <Button size="xs" variant="neutral" disabled={locked || busy} onClick={() => void run(() => tools.unpaySalary(s, m), "Payment taken back.")}>Undo</Button>
                </span>
              ) : (
                <Button size="sm" variant="neutral" disabled={locked} loading={busy} onClick={() => void run(() => tools.paySalary(s, m), `${monthShort(m)} salary marked paid.`)}>Mark paid</Button>
              )}
            </li>
          );
        })}
      </ul>

      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-ink/[0.07] px-4 py-3">
        <Button size="sm" variant="ghost" disabled={locked} onClick={onAdvance}>Give an advance</Button>
        <Button size="sm" variant="ghost" disabled={locked} onClick={onEdit}>Edit</Button>
        <Button size="sm" variant="ghost" disabled={locked || busy} onClick={() => void run(() => tools.setStaffLeft(s, working ? new Date(now) : null), working ? `${s.name} marked as left today.` : `${s.name} is back.`)}>
          {working ? "Stopped working" : "Back at work"}
        </Button>
        {owns(s) && <ConfirmButton confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteStaff(s.id), "Deleted. Their salaries stay under Expenses.")}>Delete</ConfirmButton>}
      </footer>
    </section>
  );
}

/** Adds someone who works at a property, or changes their details. Where they work is chosen once, when they are added. */
function StaffDialog({ d, existing, startBuilding, onClose }: { d: Dashboard; existing: Staff | null; startBuilding: string; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const [buildingId, setBuildingId] = useState(existing?.buildingId ?? (startBuilding || d.buildings[0].building.id));
  const [name, setName] = useState(existing?.name ?? "");
  const [role, setRole] = useState<StaffRole>(existing?.role ?? "COOK");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  const [salary, setSalary] = useState<number | null>(existing?.salary ?? null);
  const [joined, setJoined] = useState(toDateInput(existing?.joinedAt ?? now));
  const b = d.buildings.find((x) => x.building.id === buildingId)?.building ?? null;
  const day = fromDateInput(joined);
  const input = day && salary !== null ? { name, role, phone, salary, joinedAt: day } : null;
  const valid = b !== null && input !== null && staffInputValid(input) && day!.getTime() <= now;
  // Too much or too late is said as it is typed; what is missing, once they try to save.
  const errors = {
    name: checked && name.trim() === "" ? "Enter their name." : undefined,
    salary: (salary ?? 0) > MAX_SALARY ? `A salary can be at most ${rupees(MAX_SALARY)}.` : checked && !((salary ?? 0) > 0) ? "Enter the monthly salary." : undefined,
    joined: day && day.getTime() > now ? "That day hasn’t come yet." : checked && !day ? "Choose the day they started." : undefined,
  };
  const save = async () => {
    if (!b || !input || !valid) return refuse();
    if (await run(() => tools.saveStaff(b, input, existing ?? undefined), existing ? "Saved." : `${name.trim()} added.`)) onClose();
  };
  // With one property, or once they are added, there is nothing to pick: the property is named under the title.
  const pick = existing === null && d.buildings.length > 1;

  const nameField = (
    <Field label="Name">
      <input className={field} maxLength={60} autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name || undefined} />
      <Problem>{errors.name}</Problem>
    </Field>
  );
  const workField = (
    <Field label="Work">
      <Select value={role} onChange={setRole} options={STAFF_ROLES.map((r) => [r, ROLE_LABEL[r]] as const)} />
    </Field>
  );
  const phoneField = (
    <Field label="Phone" optional>
      <input className={`${field} tabular-nums`} type="tel" inputMode="tel" autoComplete="off" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
    </Field>
  );

  return (
    <AppDialog open onClose={onClose} title={existing ? `Edit ${existing.name}` : "Add staff"} description={pick ? undefined : (b?.name ?? "Property removed")} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {pick ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">{nameField}{workField}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Property">
                <Select value={buildingId} onChange={setBuildingId} options={buildingOptions(d)} />
              </Field>
              {phoneField}
            </div>
          </>
        ) : (
          <>
            {nameField}
            <div className="grid gap-4 sm:grid-cols-2">{workField}{phoneField}</div>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Salary a month">
            <RupeeField value={salary} onChange={setSalary} placeholder="e.g. 9,000" invalid={!!errors.salary} />
            <Problem>{errors.salary}</Problem>
          </Field>
          <Field label="Working since">
            <input type="date" className={field} value={joined} max={toDateInput(now)} onChange={(e) => setJoined(e.target.value)} aria-invalid={!!errors.joined || undefined} />
            <Problem>{errors.joined}</Problem>
          </Field>
        </div>
        <DialogActions onClose={onClose} busy={busy}>{existing ? "Save changes" : "Add staff"}</DialogActions>
      </form>
    </AppDialog>
  );
}

/** Money given ahead of salary. It comes back out of the salaries marked paid after it. */
function AdvanceDialog({ s, onClose }: { s: Staff; onClose: () => void }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const owed = advanceDue(s);
  const months = amount !== null && amount > 0 ? Math.ceil((owed + amount) / s.salary) : 0;
  const problem = checked && !((amount ?? 0) > 0) ? "Enter the amount." : undefined;
  const save = async () => {
    if (amount === null || amount <= 0) return refuse();
    if (await run(() => tools.addAdvance(s, amount, note), "Advance recorded.")) onClose();
  };
  return (
    <AppDialog open onClose={onClose} title={`Advance to ${s.name}`} description="Recovered from the next salaries you mark paid, and counted as an expense today.">
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-ink/[0.08] bg-white/60 px-3 py-2.5 text-sm">
          <div>
            <dt className="text-xs text-muted-2">Salary a month</dt>
            <dd className="font-semibold tabular-nums">{rupees(s.salary)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-2">Advances still to recover</dt>
            <dd className={`font-semibold tabular-nums ${owed > 0 ? "text-warn" : ""}`}>{owed > 0 ? rupees(owed) : "None"}</dd>
          </div>
        </dl>
        <Field label="Amount" hint={problem || months < 2 ? undefined : `With this, it takes ${months} months of salary to recover.`}>
          <RupeeField value={amount} onChange={setAmount} placeholder="e.g. 2,000" autoFocus invalid={!!problem} />
          <Problem>{problem}</Problem>
        </Field>
        <Field label="Note" optional>
          <input className={field} maxLength={100} placeholder="e.g. Festival" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <DialogActions onClose={onClose} busy={busy}>Record advance</DialogActions>
      </form>
    </AppDialog>
  );
}
