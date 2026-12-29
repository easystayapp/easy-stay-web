"use client";

import { ContactRound, Plus } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { ConfirmButton, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { useNamedAction } from "@/components/manage/parts";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote, ROLE_LABEL, useLiveRetry } from "@/components/manage/premium-ui";
import { Problem, RupeeField, Table, Toolbar, buildingOptions, dateIN, fromDateInput, monthShort, phoneHref, rupees, td, toDateInput, useWide } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { MAX_SALARY, STAFF_ROLES, type Staff, type StaffRole, advanceDue, salaryPayment, staffInputValid, staffMonths, staffPhoneValid } from "@/lib/manage/premium";
import { appPhone, lastTenDigits, mobileDigits } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";
import { DatePicker } from "@/components/ui/date-picker";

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
  const { tools, scope, scopeKey, now } = useManage();
  const live = useLiveRetry<Staff[]>((onData, onError) => tools.observeStaff(scope, onData, onError), `staff:${scopeKey}`);
  const [building, setBuilding] = useState("");
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [advance, setAdvance] = useState<Staff | null>(null);
  // By id, so the open history follows the live data as months are marked paid.
  const [historyId, setHistoryId] = useState<string | null>(null);
  // Only the layout in use is built (table from 60rem of room, cards below it).
  const [box, wide] = useWide(60);
  const all = (live.data ?? []).filter((s) => !building || s.buildingId === building).sort((a, b) => Number(a.leftAt !== null) - Number(b.leftAt !== null) || a.name.localeCompare(b.name));
  const working = all.filter((s) => s.leftAt === null);
  const monthly = working.reduce((sum, s) => sum + s.salary, 0);
  const owed = all.reduce((n, s) => n + staffMonths(s, now, 6).filter((m) => !s.paid[m]).length, 0);
  const placeOf = (s: Staff) => d.buildings.find((b) => b.building.id === s.buildingId)?.building.name ?? "Property removed";
  const history = all.find((s) => s.id === historyId) ?? null;

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">
          {working.length} working · <span className="font-semibold text-ink tabular-nums">{rupees(monthly)}</span> a month in salaries
          {owed > 0 && <> · <span className="font-semibold text-brand">{owed === 1 ? "1 salary unpaid" : `${owed} salaries unpaid`}</span></>}
        </p>
        <span className="flex w-full items-center gap-2 sm:w-auto">
          <span className="min-w-0 flex-1 empty:hidden sm:flex-none"><BuildingSelect d={d} value={building} onChange={setBuilding} /></span>
          <Button size="sm" className="shrink-0" disabled={locked} onClick={() => setEditing("new")}><Plus aria-hidden /> Add staff</Button>
        </span>
      </Toolbar>
      <LiveNote live={live} what="your staff" />
      {live.data !== null && all.length === 0 && <EmptyState title="No staff yet">Add the people who work at your property. Each salary you mark paid also shows under Expenses.</EmptyState>}

      {/* A table where there is room for one; cards, two side by side where they fit, on a phone or a narrow column. */}
      <div ref={box} className="@container">
        {wide && all.length > 0 && (
          <section className="admin-card overflow-hidden rounded-2xl">
            <Table head={["Name", "Property", "Salary", "Salary due", "Actions"]} min="60rem">
              {all.map((s) => (
                <StaffRow key={s.id} s={s} locked={locked} place={placeOf(s)} onEdit={() => setEditing(s)} onAdvance={() => setAdvance(s)} onHistory={() => setHistoryId(s.id)} />
              ))}
            </Table>
          </section>
        )}
        {!wide && (
          <div className="grid items-start gap-4 @[36rem]:grid-cols-2">
            {all.map((s) => (
              <StaffCard key={s.id} s={s} locked={locked} place={placeOf(s)} onEdit={() => setEditing(s)} onAdvance={() => setAdvance(s)} onHistory={() => setHistoryId(s.id)} />
            ))}
          </div>
        )}
      </div>

      {editing && <StaffDialog d={d} existing={editing === "new" ? null : editing} startBuilding={building} onClose={() => setEditing(null)} />}
      {advance && <AdvanceDialog s={advance} onClose={() => setAdvance(null)} />}
      {history && <HistoryDialog s={history} locked={locked} onClose={() => setHistoryId(null)} />}
    </>
  );
}

/** One person as a table row: who, where, the salary, what is owed, and everything that can be done. */
function StaffRow({ s, place, locked, onEdit, onAdvance, onHistory }: { s: Staff; place: string; locked: boolean; onEdit: () => void; onAdvance: () => void; onHistory: () => void }) {
  const { tools, now } = useManage();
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
        {s.phone ? <a href={phoneHref(appPhone(s.phone))} className="block text-xs font-semibold whitespace-nowrap">{appPhone(s.phone)}</a> : <span className="block text-xs text-muted-2">No phone</span>}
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
          <Pill tone="green">{working ? "Paid up" : "Nothing owed"}</Pill>
        ) : (
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Pill tone={unpaid.length > 1 ? "red" : "amber"}>{unpaid.length > 1 ? `${unpaid.length} months unpaid` : `${monthShort(oldest)} unpaid`}</Pill>
            <Button size="xs" variant="soft" disabled={locked} loading={busy} onClick={() => void run(() => tools.paySalary(s, oldest), `${monthShort(oldest)} salary marked paid.`)}>
              Mark {monthShort(oldest).split(" ")[0]} paid
            </Button>
          </span>
        )}
      </td>
      <td className={td("last")}>
        <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
          <StaffActions s={s} locked={locked} onEdit={onEdit} onAdvance={onAdvance} onHistory={onHistory} />
        </span>
      </td>
    </tr>
  );
}

/** What can be done for one person, the same in the table and on the cards: history first, delete last (on a card, apart at the end). */
function StaffActions({ s, locked, onEdit, onAdvance, onHistory, card = false }: { s: Staff; locked: boolean; onEdit: () => void; onAdvance: () => void; onHistory: () => void; card?: boolean }) {
  const { tools, now, owns } = useManage();
  const { busy, run } = useManageAction();
  const working = s.leftAt === null;
  return (
    <>
      <Button size="xs" variant="neutral" onClick={onHistory}>Salary history</Button>
      {working && <Button size="xs" variant="neutral" disabled={locked} onClick={onAdvance}>Advance</Button>}
      <Button size="xs" variant="neutral" disabled={locked} onClick={onEdit}>Edit</Button>
      <Button size="xs" variant="neutral" disabled={locked || busy} onClick={() => void run(() => tools.setStaffLeft(s, working ? new Date(now) : null), working ? `${s.name} marked as left today.` : `${s.name} is back at work.`)}>
        {working ? "Mark as left" : "Back at work"}
      </Button>
      {owns(s) && (
        <span className={card ? "ml-auto flex" : "flex"}>
          <ConfirmButton size="xs" confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteStaff(s.id), "Deleted. Their salaries stay under Expenses.")}>Delete</ConfirmButton>
        </span>
      )}
    </>
  );
}

/** The last six months of one person's salary, each to mark paid or take back. */
function HistoryDialog({ s, locked, onClose }: { s: Staff; locked: boolean; onClose: () => void }) {
  const { tools, now } = useManage();
  // Which month is being changed: only its button spins.
  const { busy, doing, run } = useNamedAction();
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
                    <Button size="xs" variant="neutral" disabled={locked || busy} loading={doing === m} onClick={() => void run(m, () => tools.unpaySalary(s, m), "Payment taken back.")}>Undo</Button>
                  ) : (
                    <Button size="xs" variant="soft" disabled={locked || busy} loading={doing === m} onClick={() => void run(m, () => tools.paySalary(s, m), `${monthShort(m)} salary marked paid.`)}>Mark paid</Button>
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

/** One person on a phone or a narrow column: who, the salary, only the months still unpaid, then the actions. */
function StaffCard({ s, place, locked, onEdit, onAdvance, onHistory }: { s: Staff; place: string; locked: boolean; onEdit: () => void; onAdvance: () => void; onHistory: () => void }) {
  const { tools, now } = useManage();
  // Which month is being marked paid: only its button spins.
  const { busy, doing, run } = useNamedAction();
  const months = staffMonths(s, now, 6);
  const unpaid = months.filter((m) => !s.paid[m]).reverse();
  const last = months.find((m) => s.paid[m]);
  const due = advanceDue(s);
  const next = salaryPayment(s, now);
  const working = s.leftAt === null;

  return (
    <section className="admin-card overflow-hidden rounded-2xl">
      <header className="flex items-start justify-between gap-3 px-4 pt-4 pb-3">
        <span className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink" aria-hidden><ContactRound className="size-4" /></span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
              {s.name}
              <Pill>{ROLE_LABEL[s.role]}</Pill>
              {!working && <Pill tone="amber">Left {dateIN(s.leftAt!)}</Pill>}
            </span>
            <span className="mt-0.5 block text-xs text-muted-2">{place} · since {dateIN(s.joinedAt)}</span>
            {s.phone ? <a href={phoneHref(appPhone(s.phone))} className="block text-xs font-semibold whitespace-nowrap">{appPhone(s.phone)}</a> : <span className="block text-xs text-muted-2">No phone</span>}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-bold tabular-nums">{rupees(s.salary)}</span>
          <span className="block text-xs text-muted-2">a month</span>
        </span>
      </header>

      {due > 0 && (
        <p className="mx-4 mb-3 rounded-xl bg-warn-bg px-3 py-2 text-xs text-warn">
          <strong className="tabular-nums">{rupees(due)}</strong> advance still to recover. The next salary pays {rupees(next.amount)} in hand.
        </p>
      )}

      <div className="border-t border-ink/[0.07] text-sm">
        {unpaid.length === 0 ? (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3">
            <Pill tone="green">{working ? "Paid up" : "Nothing owed"}</Pill>
            {last && <span className="text-xs text-muted-2">{monthShort(last)}: {rupees(s.paid[last]!.amount)} paid {dateIN(s.paid[last]!.at)}</span>}
          </p>
        ) : (
          <ul className="divide-y divide-ink/[0.07]">
            {unpaid.map((m) => (
              <li key={m} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="font-semibold">{monthShort(m)}</span>
                  <Pill tone="amber">Not paid</Pill>
                </span>
                <Button size="xs" variant="soft" className="shrink-0" disabled={locked || busy} loading={doing === m} onClick={() => void run(m, () => tools.paySalary(s, m), `${monthShort(m)} salary marked paid.`)}>Mark paid</Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-1.5 border-t border-ink/[0.07] bg-ink/[0.02] px-4 py-3">
        <StaffActions card s={s} locked={locked} onEdit={onEdit} onAdvance={onAdvance} onHistory={onHistory} />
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
  // 10 digits, as the app saves them; an older number typed with +91 or spaces is cut down to its last ten.
  const [phone, setPhone] = useState(existing ? lastTenDigits(existing.phone) : "");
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
    phone: checked && !staffPhoneValid(phone) ? `A mobile number has 10 digits; this has ${phone.length}.` : undefined,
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
      <span className="relative block">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-muted-2" aria-hidden>+91</span>
        <input className={`${field} pl-11 tabular-nums`} type="tel" inputMode="numeric" autoComplete="off" placeholder="10 digits" value={phone} onChange={(e) => setPhone(mobileDigits(e.target.value))} aria-invalid={!!errors.phone || undefined} />
      </span>
      <Problem>{errors.phone}</Problem>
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
            <DatePicker className={field} value={joined} max={toDateInput(now)} aria-invalid={!!errors.joined || undefined} onChange={setJoined} />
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
