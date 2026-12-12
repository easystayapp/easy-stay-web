"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/admin/select";
import { Field, Note, field, useAction, useAdminGet, useNow } from "@/components/admin/ui";
import { adminFetch, dateIN, istDayStart, toDateInput } from "@/lib/client/admin-api";
import { PLAN_LABEL, PLAN_PRICE, PLAN_TIERS, planChange, trialEndOf, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlan, AdminPlanContext } from "@/types/api";
import { planName, planText, roleLabel } from "./labels";

const DAY = 86_400_000;
/** While the Worker may still be clearing the request (its job runs every 15 minutes), a second activation has to be meant. */
const JUST_ACTIVATED_MS = 15 * 60_000;
const monthsText = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;
const check = "flex items-start gap-2 text-sm font-semibold text-ink";

/**
 * Activate or renew Premium / Multi-user after the payment arrives. Before anyone confirms it shows
 * when the owner's free premium ends, the plan they have, and the date the new plan will run to
 * (worked out with the server's own rule), so the team can say it on the call. Replacing a running
 * plan of the other tier, and activating again right after an activation, each need a tick.
 * `more`: opened on purpose to add months to a plan that was just activated.
 */
export function ActivatePlan({ uid, current, defaultTier = "PREMIUM", more = false, onDone }: { uid: string; current: AdminPlan | null; defaultTier?: string; more?: boolean; onDone: () => void }) {
  const [tier, setTier] = useState<PlanTier>(PLAN_TIERS.includes(defaultTier as PlanTier) ? (defaultTier as PlanTier) : "PREMIUM");
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState<string>(String(PLAN_PRICE[tier]));
  const [amountEdited, setAmountEdited] = useState(false);
  const [utr, setUtr] = useState("");
  const [replaceOk, setReplaceOk] = useState(false);
  const [again, setAgain] = useState(false);
  const now = useNow();
  const [paidOn, setPaidOn] = useState(() => toDateInput(now));
  const { busy, error, done, run } = useAction();
  // Read when the form opens, not taken from the list behind it: someone else may have activated since.
  const owner = useAdminGet<AdminPlanContext>(`/users/${encodeURIComponent(uid)}/plan`);

  const pick = (t: PlanTier, m: number) => {
    setTier(t);
    setMonths(m);
    setReplaceOk(false);
    if (!amountEdited) setAmount(String(PLAN_PRICE[t] * m));
  };

  const o = owner.data;
  const plan = o ? o.plan : current;
  const trialEnd = o ? trialEndOf(o.trialEndsAt, now) : null;
  const change = o && trialEnd !== null && Number.isInteger(months) && months >= 1 && months <= 24 ? planChange({ current: plan, tier, months, now, trialEnd }) : null;
  const replaces = change?.replaces ?? null;
  const justActivated = !!o && o.activatedAt !== null && o.activatedAt > now - JUST_ACTIVATED_MS;
  const askAgain = more || justActivated;
  const ready = !!o && o.owner && !!change && amount !== "" && !!paidOn && (!replaces || replaceOk) && (!askAgain || again);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        void run(async () => {
          try {
            await adminFetch(`/users/${encodeURIComponent(uid)}/plan`, {
              method: "POST",
              body: { tier, months, amount: Number(amount), utr, paidOn: istDayStart(paidOn), seenUntil: plan?.activeUntil ?? 0, seenActivatedAt: o?.activatedAt ?? 0, renewal: again },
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
          <Select value={tier} onChange={(t) => pick(t, months)} options={PLAN_TIERS.map((t) => [t, `${PLAN_LABEL[t]} (₹${PLAN_PRICE[t]} a month)`] as const)} />
        </Field>
        <Field label="Months paid">
          <input className={field} type="number" inputMode="numeric" min={1} max={24} value={months} onChange={(e) => pick(tier, Math.max(0, Math.floor(Number(e.target.value))))} />
        </Field>
        <Field label="Amount paid (₹)">
          <input className={field} type="number" inputMode="numeric" min={0} value={amount} onChange={(e) => { setAmount(e.target.value); setAmountEdited(true); }} />
        </Field>
        <Field label="UTR or reference">
          <input className={`${field} font-mono`} value={utr} onChange={(e) => setUtr(e.target.value)} maxLength={40} spellCheck={false} />
        </Field>
        <Field label="Paid on">
          <input className={field} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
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
                  {PLAN_LABEL[tier]} active until <span className="font-bold text-ink">{dateIN(change.activeUntil)}</span>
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
                <li>After: {PLAN_LABEL[tier]} until {dateIN(change.activeUntil)}. The {planName(replaces.tier)} time left is not carried over or added on.</li>
                {change.caretakersPausedAt !== null && (
                  <li className="font-bold">
                    Caretakers will be paused{change.caretakersPausedAt > now ? ` when the free premium ends on ${dateIN(change.caretakersPausedAt)}` : " (within a day, when the app picks up the change)"}: they only work with Multi-user.
                  </li>
                )}
              </ul>
              <label className={`${check} mt-2`}>
                <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={replaceOk} onChange={(e) => setReplaceOk(e.target.checked)} />
                The owner knows. Replace {planName(replaces.tier)} with {PLAN_LABEL[tier]}.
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

      <Button type="submit" className="mt-3" size="sm" disabled={busy || !ready}>
        {askAgain && plan?.tier === tier ? `Add ${monthsText(months)} of ${PLAN_LABEL[tier]}` : `Activate ${PLAN_LABEL[tier]}`}
      </Button>
      <Note error={error} done={done} />
    </form>
  );
}
