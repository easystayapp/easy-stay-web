"use client";

import { useState } from "react";
import { Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DAY_MS, END_REASONS, type EndReason, MAX_NOTICE_DAYS_AHEAD, type Tenancy, type TenantInput, digitsOf, lastTenDigits, moveOutDay, spaceTitle, tenantInputValid } from "@/lib/manage/models";
import type { UnitView } from "@/lib/manage/views";
import { useManage, useManageAction } from "./manage-context";
import { END_REASON_LABEL, RupeeField, dateIN, fromDateInput, ordinal, toDateInput } from "./ui";

const Actions = ({ onClose, busy, disabled, children }: { onClose: () => void; busy: boolean; disabled?: boolean; children: React.ReactNode }) => (
  <div className="flex justify-end gap-2 sm:col-span-2">
    <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
    <Button type="submit" size="sm" loading={busy} disabled={disabled}>{children}</Button>
  </div>
);

/** Adds a tenant to a vacant space, or edits one. Rent starts as the room's rent and can differ per tenant. */
export function TenantDialog({ view, bedKey, tenancy, onClose }: { view: UnitView; bedKey: string; tenancy?: Tenancy; onClose: () => void }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const { unit } = view;
  const [f, setF] = useState(() => ({
    name: tenancy?.name ?? "",
    phone: tenancy ? lastTenDigits(tenancy.phone) : "",
    rent: tenancy?.rent ?? (unit.rent as number | null),
    deposit: tenancy?.deposit ?? unit.deposit,
    joined: toDateInput(tenancy?.joinedAt ?? now),
    dueDay: tenancy?.dueDay ?? (null as number | null),
  }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const joinedAt = fromDateInput(f.joined)?.getTime() ?? null;
  const joinDay = joinedAt === null ? 1 : Math.min(28, new Date(joinedAt).getDate());
  const input: TenantInput | null = joinedAt === null ? null : { name: f.name, phone: f.phone, rent: f.rent ?? 0, deposit: f.deposit ?? 0, joinedAt, dueDay: f.dueDay ?? joinDay };
  const ready = input !== null && tenantInputValid(input);

  const save = async () => {
    if (!input || !ready) return;
    const ok = tenancy ? await run(() => repo.updateTenant(tenancy, input), "Tenant saved.") : await run(() => repo.addTenant(unit.id, bedKey, input), `${input.name.trim()} added.`);
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={tenancy ? "Edit tenant" : "Add tenant"} description={`${view.building.name}, ${spaceTitle(unit, bedKey)}`} wide>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Name">
          <input className={field} maxLength={60} autoFocus autoComplete="off" value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Mobile number" hint="10 digits.">
          <span className="relative block">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-muted-2" aria-hidden>+91</span>
            <input className={`${field} pl-11 tabular-nums`} inputMode="numeric" autoComplete="off" value={f.phone} onChange={(e) => set({ phone: digitsOf(e.target.value, 10) })} />
          </span>
        </Field>
        <Field label="Rent a month">
          <RupeeField value={f.rent} onChange={(rent) => set({ rent })} />
        </Field>
        <Field label="Deposit taken" hint="Optional.">
          <RupeeField value={f.deposit} onChange={(deposit) => set({ deposit })} />
        </Field>
        <Field label="Moved in on">
          <input type="date" className={field} value={f.joined} min="1990-01-01" max={toDateInput(now + 90 * DAY_MS)} onChange={(e) => set({ joined: e.target.value })} />
        </Field>
        <Field label="Rent is due on">
          <select className={field} value={f.dueDay ?? ""} onChange={(e) => set({ dueDay: e.target.value === "" ? null : Number(e.target.value) })}>
            <option value="">The day they moved in ({ordinal(joinDay)})</option>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>The {ordinal(d)} of every month</option>)}
          </select>
        </Field>
        <Actions onClose={onClose} busy={busy} disabled={!ready}>{tenancy ? "Save" : "Add tenant"}</Actions>
      </form>
    </AppDialog>
  );
}

/** Records that a tenant has left: the space is free again, and can go straight online. */
export function VacateDialog({ view, tenancy, onClose }: { view: UnitView; tenancy: Tenancy; onClose: () => void }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const [reason, setReason] = useState<EndReason | "">(tenancy.notice ? "NOTICE" : "");
  const [toLet, setToLet] = useState(false);
  const canList = view.building.photoUrls.length >= 3 && !view.listing?.adminBlocked;

  const save = async () => {
    const ok = await run(() => repo.vacate(tenancy, { toLet, reason: reason || null }), toLet ? `${tenancy.name} moved out. The space is online for 15 days.` : `${tenancy.name} moved out.`);
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={`${tenancy.name} has moved out?`} description={`${view.building.name}, ${spaceTitle(view.unit, tenancy.bed)}. Their rent history is kept.`}>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Why they left" hint="Optional. Only you see this.">
          <select className={field} value={reason} onChange={(e) => setReason(e.target.value as EndReason | "")}>
            <option value="">Not recorded</option>
            {END_REASONS.map((r) => <option key={r} value={r}>{END_REASON_LABEL[r]}</option>)}
          </select>
        </Field>
        <label className={`flex items-start gap-3 rounded-xl border border-ink/10 bg-white/60 p-3 text-sm ${canList ? "" : "opacity-60"}`}>
          <Checkbox checked={toLet} disabled={!canList} onCheckedChange={(v) => setToLet(v === true)} className="mt-0.5" />
          <span>
            <span className="block font-semibold">Put it online as To-Let</span>
            <span className="block text-xs text-muted-2">
              {canList ? "Shown on EasyStay for 15 days, with the property’s photos and details." : view.listing?.adminBlocked ? "This room’s listing is blocked by EasyStay." : "Add at least 3 photos to the property first."}
            </span>
          </span>
        </label>
        <Actions onClose={onClose} busy={busy}>Record move-out</Actions>
      </form>
    </AppDialog>
  );
}

/** The day a tenant will leave: recorded by the owner, or changed after the tenant gave one. */
export function NoticeDialog({ view, tenancy, onClose }: { view: UnitView; tenancy: Tenancy; onClose: () => void }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const [day, setDay] = useState(() => toDateInput(tenancy.notice?.date ?? now + 30 * DAY_MS));
  const date = fromDateInput(day);
  const valid = date !== null && moveOutDay(date, now) !== null;

  const save = async () => {
    if (!date || !valid) return;
    const ok = await run(() => repo.recordNotice(tenancy, date), `Move-out set for ${dateIN(date.getTime())}.`);
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={tenancy.notice ? "Change move-out date" : "Record move-out notice"} description={`${tenancy.name}, ${spaceTitle(view.unit, tenancy.bed)}`}>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Moving out on" hint={`From tomorrow up to ${MAX_NOTICE_DAYS_AHEAD} days ahead. The tenant stays until you record the move-out.`}>
          <input type="date" className={field} value={day} min={toDateInput(now + DAY_MS)} max={toDateInput(now + MAX_NOTICE_DAYS_AHEAD * DAY_MS)} onChange={(e) => setDay(e.target.value)} aria-invalid={!valid || undefined} />
        </Field>
        <Actions onClose={onClose} busy={busy} disabled={!valid}>Save date</Actions>
      </form>
    </AppDialog>
  );
}
