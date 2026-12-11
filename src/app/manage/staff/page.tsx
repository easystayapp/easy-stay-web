"use client";

import { ContactRound, Plus } from "lucide-react";
import { useState } from "react";
import { ConfirmButton, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote, ROLE_LABEL } from "@/components/manage/premium-ui";
import { RupeeField, Toolbar, dateIN, fromDateInput, monthShort, phoneHref, rupees, toDateInput } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { STAFF_ROLES, type Staff, type StaffRole, advanceDue, salaryPayment, staffInputValid, staffMonths } from "@/lib/manage/premium";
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
  const all = (live.data ?? []).filter((s) => !building || s.buildingId === building).sort((a, b) => Number(a.leftAt !== null) - Number(b.leftAt !== null) || a.name.localeCompare(b.name));
  const monthly = all.filter((s) => s.leftAt === null).reduce((sum, s) => sum + s.salary, 0);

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

      <div className="grid gap-4 xl:grid-cols-2">
        {all.map((s) => (
          <StaffCard key={s.id} s={s} locked={locked} place={d.buildings.find((b) => b.building.id === s.buildingId)?.building.name ?? "Property removed"} onEdit={() => setEditing(s)} onAdvance={() => setAdvance(s)} />
        ))}
      </div>

      {editing && <StaffDialog d={d} existing={editing === "new" ? null : editing} startBuilding={building} onClose={() => setEditing(null)} />}
      {advance && <AdvanceDialog s={advance} onClose={() => setAdvance(null)} />}
    </>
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
                  <Button size="xs" variant="ghost" disabled={locked || busy} onClick={() => void run(() => tools.unpaySalary(s, m), "Payment taken back.")}>Undo</Button>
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

function StaffDialog({ d, existing, startBuilding, onClose }: { d: Dashboard; existing: Staff | null; startBuilding: string; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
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
  const save = async () => {
    if (!b || !input) return;
    if (await run(() => tools.saveStaff(b, input, existing ?? undefined), existing ? "Saved." : `${name.trim()} added.`)) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={existing ? `Edit ${existing.name}` : "Add staff"} wide>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name">
          <input className={field} maxLength={60} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Work">
          <select className={field} value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
            {STAFF_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
        </Field>
        <Field label="Property">
          <select className={field} value={buildingId} disabled={existing !== null} onChange={(e) => setBuildingId(e.target.value)}>
            {d.buildings.map((x) => <option key={x.building.id} value={x.building.id}>{x.building.name}</option>)}
          </select>
        </Field>
        <Field label="Phone" hint="Optional.">
          <input className={field} type="tel" inputMode="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Salary a month">
          <RupeeField value={salary} onChange={setSalary} placeholder="9,000" />
        </Field>
        <Field label="Working since">
          <input type="date" className={field} value={joined} max={toDateInput(now)} onChange={(e) => setJoined(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={!valid}>{existing ? "Save changes" : "Add staff"}</Button>
        </div>
      </form>
    </AppDialog>
  );
}

function AdvanceDialog({ s, onClose }: { s: Staff; onClose: () => void }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const [amount, setAmount] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const save = async () => {
    if (amount === null || amount <= 0) return;
    if (await run(() => tools.addAdvance(s, amount, note), "Advance recorded.")) onClose();
  };
  return (
    <AppDialog open onClose={onClose} title={`Advance to ${s.name}`} description="Recovered from the next salaries you mark paid, and counted as an expense today.">
      <form
        className="mt-5 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Amount">
          <RupeeField value={amount} onChange={setAmount} placeholder="2,000" />
        </Field>
        <Field label="Note" hint="Optional.">
          <input className={field} maxLength={100} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={amount === null || amount <= 0}>Record advance</Button>
        </div>
      </form>
    </AppDialog>
  );
}
