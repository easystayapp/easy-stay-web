"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Note, field, useAction, useNow } from "@/components/admin/ui";
import { adminFetch, dateIN, istDayStart, toDateInput } from "@/lib/client/admin-api";
import { PLAN_LABEL, PLAN_PRICE, PLAN_TIERS, planActiveUntil, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlan } from "@/types/api";

/** Activate or renew Premium / Multi-user after the payment arrives. */
export function ActivatePlan({ uid, current, defaultTier = "PREMIUM", onDone }: { uid: string; current: AdminPlan | null; defaultTier?: string; onDone: () => void }) {
  const [tier, setTier] = useState<PlanTier>(PLAN_TIERS.includes(defaultTier as PlanTier) ? (defaultTier as PlanTier) : "PREMIUM");
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState<string>(String(PLAN_PRICE[tier]));
  const [amountEdited, setAmountEdited] = useState(false);
  const [utr, setUtr] = useState("");
  const now = useNow();
  const [paidOn, setPaidOn] = useState(() => toDateInput(now));
  const { busy, error, done, run } = useAction();

  const pick = (t: PlanTier, m: number) => {
    setTier(t);
    setMonths(m);
    if (!amountEdited) setAmount(String(PLAN_PRICE[t] * m));
  };
  const until = Number.isInteger(months) && months > 0 ? planActiveUntil({ current, tier, months, now }) : null;
  const renews = current && current.tier === tier && current.activeUntil > now;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await adminFetch(`/users/${encodeURIComponent(uid)}/plan`, { method: "POST", body: { tier, months, amount: Number(amount), utr, paidOn: istDayStart(paidOn) } });
          onDone();
        }, "Activated. The owner is told within 15 minutes.");
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Plan">
          <select className={field} value={tier} onChange={(e) => pick(e.target.value as PlanTier, months)}>
            {PLAN_TIERS.map((t) => <option key={t} value={t}>{PLAN_LABEL[t]} (₹{PLAN_PRICE[t]} a month)</option>)}
          </select>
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
      <p className="mt-3 text-sm text-muted-2">
        {until ? (
          <>
            {PLAN_LABEL[tier]} will be active until <span className="font-bold text-ink">{dateIN(until)}</span>
            {renews ? ", added to the current end date." : ", counted from today."}
          </>
        ) : (
          "Enter how many months were paid."
        )}
      </p>
      <Button type="submit" className="mt-3" size="sm" disabled={busy || !until || amount === "" || !paidOn}>Activate {PLAN_LABEL[tier]}</Button>
      <Note error={error} done={done} />
    </form>
  );
}
