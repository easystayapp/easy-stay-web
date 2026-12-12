"use client";

import { useState } from "react";
import { Select } from "@/components/admin/select";
import { Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { DAY_MS, END_REASONS, type EndReason, MAX_NOTICE_DAYS_AHEAD, type Tenancy, type TenantInput, digitsOf, lastTenDigits, moveOutDay, spaceTitle, tenantInputValid } from "@/lib/manage/models";
import type { UnitView } from "@/lib/manage/views";
import { DialogActions, useFormCheck } from "./dialog-form";
import { useManage, useManageAction } from "./manage-context";
import { END_REASON_LABEL, Problem, RupeeField, dateIN, fromDateInput, ordinal, toDateInput } from "./ui";

const EARLIEST_MOVE_IN = "1990-01-01";
const MOVE_IN_DAYS_AHEAD = 90;

/** Adds a tenant to a vacant space, or edits one. Rent starts as the room's rent and can differ per tenant. */
export function TenantDialog({ view, bedKey, tenancy, onClose }: { view: UnitView; bedKey: string; tenancy?: Tenancy; onClose: () => void }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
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
  const latest = toDateInput(now + MOVE_IN_DAYS_AHEAD * DAY_MS);
  const errors = checked
    ? {
        name: f.name.trim() === "" ? "Enter the tenant’s name." : undefined,
        phone: f.phone.length === 10 ? undefined : f.phone === "" ? "Enter their mobile number." : `A mobile number has 10 digits; this has ${f.phone.length}.`,
        rent: (f.rent ?? 0) > 0 ? undefined : "Enter the monthly rent.",
        joined: joinedAt === null ? "Choose the day they moved in." : f.joined < EARLIEST_MOVE_IN || f.joined > latest ? `Choose a day no more than ${MOVE_IN_DAYS_AHEAD} days ahead.` : undefined,
      }
    : {};

  const save = async () => {
    if (!input || !tenantInputValid(input) || f.joined < EARLIEST_MOVE_IN || f.joined > latest) return refuse();
    const ok = tenancy ? await run(() => repo.updateTenant(tenancy, input), "Tenant saved.") : await run(() => repo.addTenant(unit.id, bedKey, input), `${input.name.trim()} added.`);
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={tenancy ? "Edit tenant" : "Add tenant"} description={`${view.building.name}, ${spaceTitle(unit, bedKey)}`} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input className={field} maxLength={60} autoFocus autoComplete="off" value={f.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={!!errors.name || undefined} />
            <Problem>{errors.name}</Problem>
          </Field>
          <Field label="Mobile number">
            <span className="relative block">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-muted-2" aria-hidden>+91</span>
              <input className={`${field} pl-11 tabular-nums`} type="tel" inputMode="numeric" autoComplete="off" placeholder="10 digits" value={f.phone} onChange={(e) => set({ phone: digitsOf(e.target.value, 10) })} aria-invalid={!!errors.phone || undefined} />
            </span>
            <Problem>{errors.phone}</Problem>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Rent a month">
            <RupeeField value={f.rent} onChange={(rent) => set({ rent })} invalid={!!errors.rent} />
            <Problem>{errors.rent}</Problem>
          </Field>
          <Field label="Deposit taken" optional>
            <RupeeField value={f.deposit} onChange={(deposit) => set({ deposit })} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Moved in on">
            <input type="date" className={field} value={f.joined} min={EARLIEST_MOVE_IN} max={latest} onChange={(e) => set({ joined: e.target.value })} aria-invalid={!!errors.joined || undefined} />
            <Problem>{errors.joined}</Problem>
          </Field>
          <Field label="Rent is due on">
            <Select
              value={String(f.dueDay ?? "")}
              onChange={(v) => set({ dueDay: v === "" ? null : Number(v) })}
              options={[["", `The day they moved in (${ordinal(joinDay)})`], ...Array.from({ length: 28 }, (_, i) => [String(i + 1), `The ${ordinal(i + 1)} of every month`] as const)]}
            />
          </Field>
        </div>
        <DialogActions onClose={onClose} busy={busy}>{tenancy ? "Save" : "Add tenant"}</DialogActions>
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
        <Field label="Why they left" optional hint="Only you see this.">
          <Select value={reason} onChange={setReason} options={[["", "Not recorded"], ...END_REASONS.map((r) => [r, END_REASON_LABEL[r]] as const)]} />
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
        <DialogActions onClose={onClose} busy={busy}>Record move-out</DialogActions>
      </form>
    </AppDialog>
  );
}

/** The day a tenant will leave: recorded by the owner, or changed after the tenant gave one. */
export function NoticeDialog({ view, tenancy, onClose }: { view: UnitView; tenancy: Tenancy; onClose: () => void }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const [day, setDay] = useState(() => toDateInput(tenancy.notice?.date ?? now + 30 * DAY_MS));
  const { form, checked, refuse } = useFormCheck();
  const date = fromDateInput(day);
  const valid = date !== null && moveOutDay(date, now) !== null;
  // A day outside the allowed range is said straight away; an empty box, once they try to save.
  const problem = valid ? undefined : date !== null ? `Choose a day from tomorrow up to ${MAX_NOTICE_DAYS_AHEAD} days ahead.` : checked ? "Choose the day they will move out." : undefined;

  const save = async () => {
    if (!date || !valid) return refuse();
    const ok = await run(() => repo.recordNotice(tenancy, date), `Move-out set for ${dateIN(date.getTime())}.`);
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={tenancy.notice ? "Change move-out date" : "Record move-out notice"} description={`${tenancy.name}, ${spaceTitle(view.unit, tenancy.bed)}`}>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Moving out on" hint={problem ? undefined : `From tomorrow up to ${MAX_NOTICE_DAYS_AHEAD} days ahead. The tenant stays until you record the move-out.`}>
          <input type="date" className={field} value={day} min={toDateInput(now + DAY_MS)} max={toDateInput(now + MAX_NOTICE_DAYS_AHEAD * DAY_MS)} onChange={(e) => setDay(e.target.value)} aria-invalid={!!problem || undefined} />
          <Problem>{problem}</Problem>
        </Field>
        <DialogActions onClose={onClose} busy={busy}>Save date</DialogActions>
      </form>
    </AppDialog>
  );
}
