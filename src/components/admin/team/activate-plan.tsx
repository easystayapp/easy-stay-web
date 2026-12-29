"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/admin/select";
import { Field, Note, field, useAction, useAdminGet, useNow } from "@/components/admin/ui";
import { adminFetch, dateIN, istDayStart, toDateInput } from "@/lib/client/admin-api";
import { byPrice, planById, planFor } from "@/lib/domain/plan-catalog";
import { PLAN_LABEL, PLAN_TIERS, planChange, trialEndOf, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlan, AdminPlanCatalog, AdminPlanContext } from "@/types/api";
import { planName, planText, roleLabel } from "./labels";
import { DatePicker } from "@/components/ui/date-picker";

const DAY = 86_400_000;
/** While the Worker may still be clearing the request (its job runs every 15 minutes), a second activation has to be meant. */
const JUST_ACTIVATED_MS = 15 * 60_000;
const monthsText = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;
const check = "flex items-start gap-2 text-sm font-semibold text-ink";

/**
 * Activate or renew a paid plan (one of the Plans page's) after the payment arrives. Before anyone confirms it shows
 * when the owner's free premium ends, the plan they have, and the date the new plan will run to
 * (worked out with the server's own rule), so the team can say it on the call. Replacing a running
 * plan of the other tier, and activating again right after an activation, each need a tick.
 * `more`: opened on purpose to add months to a plan that was just activated.
 */
export function ActivatePlan({ uid, current, defaultTier = "PREMIUM", more = false, onDone, onCancel }: { uid: string; current: AdminPlan | null; defaultTier?: string; more?: boolean; onDone: () => void; onCancel?: () => void }) {
  // The plan chosen; until someone picks, the cheapest offered plan with the access they asked for.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [months, setMonths] = useState(1);
  // Until someone types an amount, it follows the chosen plan's price times the months.
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [utr, setUtr] = useState("");
  const [replaceOk, setReplaceOk] = useState(false);
  const [again, setAgain] = useState(false);
  const now = useNow();
  const [paidOn, setPaidOn] = useState(() => toDateInput(now));
  const { busy, error, done, run } = useAction();
  // Read when the form opens, not taken from the list behind it: someone else may have activated since.
  // `fresh`: nothing kept from an earlier look at this person either.
  const owner = useAdminGet<AdminPlanContext>(`/users/${encodeURIComponent(uid)}/plan`, { fresh: true });
  const plans = useAdminGet<AdminPlanCatalog>("/plans");
  const catalog = plans.data?.catalog ?? null;
  const paid = catalog ? byPrice(catalog.plans.filter((p) => p.access !== "FREE")) : [];
  const askedTier: PlanTier = PLAN_TIERS.includes(defaultTier as PlanTier) ? (defaultTier as PlanTier) : "PREMIUM";
  const chosen = catalog ? (planById(catalog, pickedId) ?? planFor(catalog, askedTier)) : null;
  const tier: PlanTier = chosen && chosen.access !== "FREE" ? chosen.access : askedTier;
  const tierName = chosen?.name ?? PLAN_LABEL[tier];
  const amount = typedAmount ?? (chosen ? String(chosen.price * months) : "");

  const pick = (id: string | null, m: number) => {
    if (id) setPickedId(id);
    setMonths(m);
    setReplaceOk(false);
  };

  const o = owner.data;
  const plan = o ? o.plan : current;
  const trialEnd = o ? trialEndOf(o.trialEndsAt, now) : null;
  const change = o && trialEnd !== null && Number.isInteger(months) && months >= 1 && months <= 24 ? planChange({ current: plan, tier, months, now, trialEnd }) : null;
  const replaces = change?.replaces ?? null;
  const justActivated = !!o && o.activatedAt !== null && o.activatedAt > now - JUST_ACTIVATED_MS;
  const askAgain = more || justActivated;
  const ready = !!chosen && !!o && o.owner && !!change && amount !== "" && !!paidOn && (!replaces || replaceOk) && (!askAgain || again);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        void run(async () => {
          try {
            await adminFetch(`/users/${encodeURIComponent(uid)}/plan`, {
              method: "POST",
              body: { planId: chosen?.id, tier, months, amount: Number(amount), utr, paidOn: istDayStart(paidOn), seenUntil: plan?.activeUntil ?? 0, seenActivatedAt: o?.activatedAt ?? 0, renewal: again },
            });
          } finally {
            // Whether it worked or was refused, the dates below must be the owner's dates now.
            setReplaceOk(false);
            setAgain(false);
            void owner.reload();
          }
          onDone();
        }, "Activated. The owner is told within 15 minutes.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Plan">
          {chosen ? (
            <Select value={chosen.id} onChange={(id) => pick(id, months)} options={paid.map((p) => [p.id, `${p.name} (₹${p.price} a month${p.offered ? "" : ", not offered"})`] as const)} />
          ) : (
            <p className="flex h-10 items-center text-sm text-muted-2">{plans.error ? "Couldn’t load the plans." : "Loading plans…"}</p>
          )}
        </Field>
        <Field label="Months paid">
          <input className={field} type="number" inputMode="numeric" min={1} max={24} value={months} onChange={(e) => pick(null, Math.max(0, Math.floor(Number(e.target.value))))} />
        </Field>
        <Field label="Amount paid (₹)">
          <input className={field} type="number" inputMode="numeric" min={0} value={amount} onChange={(e) => setTypedAmount(e.target.value)} />
        </Field>
        <Field label="UTR or reference">
          <input className={`${field} font-mono`} value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={40} spellCheck={false} />
        </Field>
        <Field label="Paid on">
          {/* A payment can't have been made on a day still to come. */}
          <DatePicker className={field} value={paidOn} max={toDateInput(now)} required onChange={setPaidOn} />
        </Field>
      </div>

      {owner.error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-brand-dark">
          Couldn’t read this owner’s free premium and plan: {owner.error}{" "}
          <button type="button" className="underline" onClick={() => void owner.reload()}>Try again</button>
        </p>
      ) : !o || trialEnd === null ? (
        <p className="mt-3 text-sm text-muted-2">Checking this owner’s free premium and plan…</p>
      ) : !o.owner ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-brand-dark">
          A plan can only be activated for a verified owner. This person is: {roleLabel(o.role)}. Approve or unblock them first.
        </p>
      ) : (
        <>
          <dl className="admin-well mt-3 grid gap-x-6 gap-y-1.5 rounded-xl px-4 py-3 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-2">Free premium</dt>
            <dd>
              {trialEnd > now ? <>runs until <span className="font-bold text-ink">{dateIN(trialEnd)}</span></> : <>ended on {dateIN(trialEnd)}</>}
              {o.trialEndsAt === null && " (not saved yet; this is the date the app will set)"}
            </dd>
            <dt className="text-muted-2">Plan now</dt>
            <dd>{planText(plan, now)}</dd>
            <dt className="text-muted-2">After this</dt>
            <dd aria-live="polite">
              {change ? (
                <>
                  {tierName} active until <span className="font-bold text-ink">{dateIN(change.activeUntil)}</span>
                  {change.from === "today"
                    ? `: ${monthsText(months)} counted from today.`
                    : change.from === "renewal"
                      ? `: ${monthsText(months)} added to the current end date (${dateIN(change.startsAt)}).`
                      : `: ${monthsText(months)} counted from the end of the free premium (${dateIN(change.startsAt)}), so nothing paid for is used up while everything is still free.`}
                </>
              ) : (
                "Enter how many months were paid (1 to 24)."
              )}
            </dd>
          </dl>

          {change && replaces && (
            <div className="mt-3 rounded-xl border border-star/30 bg-warn-bg px-4 py-3 text-sm">
              <p className="font-bold text-ink">This replaces the {planName(replaces.tier)} plan they are on</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">
                <li>Now: {planName(replaces.tier)}, paid until {dateIN(replaces.activeUntil)} ({Math.max(1, Math.ceil((replaces.activeUntil - now) / DAY))} days left).</li>
                <li>After: {tierName} until {dateIN(change.activeUntil)}. The {planName(replaces.tier)} time left is not carried over or added on.</li>
                {change.caretakersPausedAt !== null && (
                  <li className="font-bold">
                    Caretakers will be paused{change.caretakersPausedAt > now ? ` when the free premium ends on ${dateIN(change.caretakersPausedAt)}` : " (within a day, when the app picks up the change)"}: they only work with Pro.
                  </li>
                )}
              </ul>
              <label className={`${check} mt-2`}>
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={replaceOk} onChange={(e) => setReplaceOk(e.target.checked)} />
                The owner knows. Replace {planName(replaces.tier)} with {tierName}.
              </label>
            </div>
          )}

          {askAgain && (
            <div className="mt-3 rounded-xl border border-star/30 bg-warn-bg px-4 py-3 text-sm">
              <p className="font-bold text-ink">
                {justActivated ? `A plan was activated for this owner in the last 15 minutes: ${planText(plan, now)}.` : `This request is already activated: ${planText(plan, now)}.`}
              </p>
              <p className="text-ink">Activating again adds to it. Do this only for another payment.</p>
              <label className={`${check} mt-2`}>
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={again} onChange={(e) => setAgain(e.target.checked)} />
                This is another payment. Add more months.
              </label>
            </div>
          )}
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy || !ready}>
        {askAgain && plan?.tier === tier ? `Add ${monthsText(months)} of ${tierName}` : `Activate ${tierName}`}
      </Button>
        {onCancel && <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>Cancel</Button>}
      </div>
      <Note error={error} done={done} />
    </form>
  );
}
