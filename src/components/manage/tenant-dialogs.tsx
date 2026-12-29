"use client";

import { useState } from "react";
import { Select } from "@/components/admin/select";
import { Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import {
  DAY_MS,
  END_REASONS,
  type EndReason,
  MAX_NOTICE_DAYS_AHEAD,
  MAX_RENT,
  MAX_TENANTS_PER_BUILDING,
  TENANT_LIMIT_MESSAGE,
  type Tenancy,
  type TenantInput,
  isActive,
  lastTenDigits,
  monthKey,
  monthLabel,
  owedForStay,
  unpaidOfStay,
  moveOutDay,
  spaceTitle,
  tenantInputValid,
  tenantsInBuilding,
} from "@/lib/manage/models";
import type { UnitView } from "@/lib/manage/views";
import { DialogActions, useFormCheck } from "./dialog-form";
import { useManage, useManageAction } from "./manage-context";
import { InviteBody } from "./tenant-extras";
import { END_REASON_LABEL, PhoneField, Problem, RupeeField, dateIN, fromDateInput, ordinal, rupees, toDateInput } from "./ui";
import { DatePicker } from "@/components/ui/date-picker";

const EARLIEST_MOVE_IN = "1990-01-01";
const MOVE_IN_DAYS_AHEAD = 90;

/** Adds a tenant to a vacant space, or edits one. Rent starts as the room's rent and can differ per tenant. */
export function TenantDialog({ view, bedKey, tenancy, onClose }: { view: UnitView; bedKey: string; tenancy?: Tenancy; onClose: () => void }) {
  const { repo, now, data } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const { unit } = view;
  // A property holds up to 100 current tenants; the repository refuses the next one as well.
  const propertyFull = !tenancy && !!data && tenantsInBuilding(data.units.map((u) => u.unit), unit.buildingId) >= MAX_TENANTS_PER_BUILDING;
  const [f, setF] = useState(() => ({
    name: tenancy?.name ?? "",
    phone: tenancy ? lastTenDigits(tenancy.phone) : "",
    rent: tenancy?.rent ?? (unit.rent as number | null),
    deposit: tenancy?.deposit ?? unit.deposit,
    joined: toDateInput(tenancy?.joinedAt ?? now),
    dueDay: tenancy?.dueDay ?? (null as number | null),
  }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  // One rent is kept per tenant, so a new amount applies to every month not yet paid: say which, oldest first.
  const repriced = tenancy && isActive(tenancy) && (f.rent ?? 0) > 0 && f.rent !== tenancy.rent ? [...unpaidOfStay(tenancy, now)].reverse().filter((m) => m < monthKey(now)) : [];

  const joinedAt = fromDateInput(f.joined)?.getTime() ?? null;
  const joinDay = joinedAt === null ? 1 : Math.min(28, new Date(joinedAt).getDate());
  const input: TenantInput | null = joinedAt === null ? null : { name: f.name, phone: f.phone, rent: f.rent ?? 0, deposit: f.deposit ?? 0, joinedAt, dueDay: f.dueDay ?? joinDay };
  const latest = toDateInput(now + MOVE_IN_DAYS_AHEAD * DAY_MS);
  // An amount past the limit is said as it is typed; what is missing, once they try to save.
  const tooMuch = {
    rent: (f.rent ?? 0) > MAX_RENT ? `Rent can’t be more than ${rupees(MAX_RENT)} a month.` : undefined,
    deposit: (f.deposit ?? 0) > MAX_RENT ? `A deposit can’t be more than ${rupees(MAX_RENT)}.` : undefined,
  };
  const errors: { name?: string; phone?: string; rent?: string; deposit?: string; joined?: string } = checked
    ? {
        name: f.name.trim() === "" ? "Enter the tenant’s name." : undefined,
        phone: f.phone.length === 10 ? undefined : f.phone === "" ? "Enter their mobile number." : `A mobile number has 10 digits; this has ${f.phone.length}.`,
        rent: tooMuch.rent ?? ((f.rent ?? 0) > 0 ? undefined : "Enter the monthly rent."),
        deposit: tooMuch.deposit,
        joined: joinedAt === null ? "Choose the day they moved in." : f.joined < EARLIEST_MOVE_IN || f.joined > latest ? `Choose a day no more than ${MOVE_IN_DAYS_AHEAD} days ahead.` : undefined,
      }
    : tooMuch;

  // Once a new tenant is added, the dialog offers an invite to the app instead of closing.
  const [added, setAdded] = useState(false);
  const save = async () => {
    if (!input || !tenantInputValid(input) || tooMuch.rent || tooMuch.deposit || f.joined < EARLIEST_MOVE_IN || f.joined > latest) return refuse();
    if (tenancy) {
      if (await run(() => repo.updateTenant(tenancy, input), "Tenant saved.")) onClose();
    } else if (await run(() => repo.addTenant(unit.id, bedKey, input), `${input.name.trim()} added.`)) setAdded(true);
  };

  if (added) {
    // The new tenancy arrives with the live data, a moment after the write.
    const fresh = data?.tenancies.find((x) => x.unitId === unit.id && x.bed === bedKey && isActive(x)) ?? null;
    const first = f.name.trim().split(" ")[0] || "them";
    return (
      <AppDialog open onClose={onClose} title={`${f.name.trim()} added`} description={`${view.building.name}, ${spaceTitle(unit, bedKey)}`}>
        <p className="mt-4 text-sm font-bold">Invite {first} to the EasyStay app?</p>
        <div className="mt-2">{fresh ? <InviteBody t={fresh} /> : <Spinner className="size-5 text-brand" aria-label="Loading" />}</div>
        <div className="mt-5 flex justify-end border-t border-ink/[0.07] pt-4">
          <Button size="sm" variant="neutral" className="max-sm:flex-1" onClick={onClose}>Done</Button>
        </div>
      </AppDialog>
    );
  }

  if (propertyFull) {
    return (
      <AppDialog open onClose={onClose} title="This property is full" description={`${view.building.name}, ${spaceTitle(unit, bedKey)}`}>
        <p className="mt-4 text-sm">{TENANT_LIMIT_MESSAGE} Record a move-out first, or add this tenant to another property.</p>
        <div className="mt-5 flex justify-end border-t border-ink/[0.07] pt-4">
          <Button size="sm" variant="neutral" className="max-sm:flex-1" onClick={onClose}>Close</Button>
        </div>
      </AppDialog>
    );
  }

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
            {/* The tenant's number, not the owner's: the browser shouldn't offer the one it knows. */}
            <PhoneField value={f.phone} onChange={(phone) => set({ phone })} invalid={!!errors.phone} autoComplete="off" />
            <Problem>{errors.phone}</Problem>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Rent a month">
            <RupeeField value={f.rent} onChange={(rent) => set({ rent })} invalid={!!errors.rent} />
            <Problem>{errors.rent}</Problem>
          </Field>
          <Field label="Deposit taken" optional>
            <RupeeField value={f.deposit} onChange={(deposit) => set({ deposit })} invalid={!!errors.deposit} />
            <Problem>{errors.deposit}</Problem>
          </Field>
        </div>
        {repriced.length > 0 && (
          <p role="note" className="-mt-2 rounded-xl border border-star/40 bg-star/10 p-3 text-sm text-muted-2">
            <strong className="text-ink">{repriced.map((m) => monthLabel(m).split(" ")[0]).join(", ")} {repriced.length === 1 ? "is" : "are"} still unpaid</strong> and will show at the new rent too. If {repriced.length === 1 ? "it was" : "they were"} at {rupees(tenancy!.rent)}, mark {repriced.length === 1 ? "it" : "them"} paid before changing the rent.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Moved in on">
            <DatePicker className={field} value={f.joined} min={EARLIEST_MOVE_IN} max={latest} aria-invalid={!!errors.joined || undefined} onChange={(v) => set({ joined: v })} />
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
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const [reason, setReason] = useState<EndReason | "">(tenancy.notice ? "NOTICE" : "");
  const [toLet, setToLet] = useState(false);
  const canList = view.building.photoUrls.length >= 3 && !view.listing?.adminBlocked;
  // Rent stops being chased at move-out, so say what is still unpaid before it leaves the Rent page.
  const unpaid = unpaidOfStay(tenancy, now);

  const save = async () => {
    const ok = await run(() => repo.vacate(tenancy, { toLet, reason: reason || null }), toLet ? `${tenancy.name} moved out. The space is online.` : `${tenancy.name} moved out.`);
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
        {unpaid.length > 0 && (
          <div role="note" className="rounded-xl border border-star/40 bg-star/10 p-3 text-sm">
            <p className="font-semibold text-ink">
              {tenancy.name || "This tenant"} hasn’t paid {rupees(owedForStay(tenancy, now))} ({[...unpaid].reverse().map((m) => monthLabel(m).split(" ")[0]).join(", ")}).
            </p>
            <p className="mt-1 text-muted-2">
              After the move-out this is no longer shown as due or reminded. Collect it or take it from the deposit first; you can still mark those months paid later, on the tenant’s page under Moved out.
            </p>
          </div>
        )}
        <Field label="Why they left" optional hint="Only you see this.">
          <Select value={reason} onChange={setReason} options={[["", "Not recorded"], ...END_REASONS.map((r) => [r, END_REASON_LABEL[r]] as const)]} />
        </Field>
        <label className={`flex items-start gap-3 rounded-xl border border-ink/10 bg-white/60 p-3 text-sm ${canList ? "" : "opacity-60"}`}>
          <Checkbox checked={toLet} disabled={!canList} onCheckedChange={(v) => setToLet(v === true)} className="mt-0.5" />
          <span>
            <span className="block font-semibold">Put it online as To-Let</span>
            <span className="block text-xs text-muted-2">
              {canList ? "Shown on EasyStay until you take it offline, with the property’s photos and details." : view.listing?.adminBlocked ? "This room’s listing is blocked by EasyStay." : "Add at least 3 photos to the property first."}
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
          <DatePicker className={field} value={day} min={toDateInput(now + DAY_MS)} max={toDateInput(now + MAX_NOTICE_DAYS_AHEAD * DAY_MS)} aria-invalid={!!problem || undefined} onChange={setDay} />
          <Problem>{problem}</Problem>
        </Field>
        <DialogActions onClose={onClose} busy={busy}>Save date</DialogActions>
      </form>
    </AppDialog>
  );
}
