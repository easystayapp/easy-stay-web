"use client";

import Link from "@/components/ui/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmButton, Field, Note, Segmented, field, useAction, useNow } from "@/components/admin/ui";
import { planName } from "@/components/admin/team/labels";
import { adminFetch, dateIN, istDayStart, rupees, toDateInput } from "@/lib/client/admin-api";
import type { AdminPaymentChange, AdminRevenuePayment } from "@/types/api";
import { upperMeridiem } from "@/lib/domain/format";
import { DatePicker } from "@/components/ui/date-picker";

const when = (ms: number) => upperMeridiem(new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }));
const FIELD_LABEL: Record<string, string> = { amount: "amount", utr: "UTR", paidOn: "paid date" };
const showValue = (k: string, v: unknown) => (v === null || v === undefined || v === "" ? "none" : k === "amount" ? rupees(Number(v)) : k === "paidOn" ? dateIN(Number(v)) : String(v));

/** One line per correction, void or restore: who, when, why, and for a correction what changed. */
export function PaymentHistory({ history }: { history: AdminPaymentChange[] }) {
  if (!history.length) return null;
  return (
    <ol className="space-y-2 text-sm">
      {history.map((h, i) => (
        <li key={i} className="rounded-xl bg-ink/[0.03] px-3 py-2">
          <p className="font-semibold text-ink">
            {h.kind === "correct" ? "Corrected" : h.kind === "void" ? "Voided" : "Restored"}
            <span className="font-normal text-muted-2"> by {h.byName ?? "the team"}, {when(h.at)}</span>
          </p>
          {h.kind === "correct" && h.before && h.after && (
            <ul className="mt-0.5 text-muted-2">
              {Object.keys(h.after).map((k) => (
                <li key={k}>
                  {FIELD_LABEL[k] ?? k}: {showValue(k, h.before?.[k])} <span aria-hidden>→</span><span className="sr-only">to</span> <span className="font-semibold text-ink">{showValue(k, h.after?.[k])}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-0.5 text-muted-2">“{h.reason}”</p>
        </li>
      ))}
    </ol>
  );
}

/**
 * Fix a payment recorded by mistake: correct the amount, UTR or paid date, or void it (a voided
 * payment stays listed and counts towards no total; it can be restored). Changes the record only,
 * never the owner's plan. `seen` (the history length this form opened with) stops two people
 * overwriting each other.
 */
export function PaymentFix({ p, onDone, onCancel }: { p: AdminRevenuePayment; onDone: (message: string) => void; onCancel: () => void }) {
  const [mode, setMode] = useState<"correct" | "void">(p.voided ? "void" : "correct");
  const [amount, setAmount] = useState(String(p.amount));
  const [utr, setUtr] = useState(p.utr ?? "");
  const [paidOn, setPaidOn] = useState(toDateInput(p.paidOn));
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  const seen = p.history.length;
  const now = useNow();

  const changes: Record<string, unknown> = {};
  if (amount !== "" && Number(amount) !== p.amount) changes.amount = Number(amount);
  if (utr.trim() !== (p.utr ?? "")) changes.utr = utr.trim();
  if (paidOn && istDayStart(paidOn) !== p.paidOn) changes.paidOn = istDayStart(paidOn);
  const hasReason = reason.trim().length >= 3;
  const id = encodeURIComponent(p.id);

  const save = async () => {
    if (await run(() => adminFetch(`/plan-payments/${id}`, { method: "PATCH", body: { ...changes, reason: reason.trim(), seen } }))) onDone("Payment corrected.");
  };
  const toggleVoid = async () => {
    if (await run(() => adminFetch(`/plan-payments/${id}/void`, { method: "POST", body: { void: !p.voided, reason: reason.trim(), seen } }))) onDone(p.voided ? "Payment restored." : "Payment voided. It no longer counts in any total.");
  };

  return (
    <div className="space-y-4 rounded-2xl border border-ink/[0.08] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-2">
          <span className="font-semibold text-ink">{p.ownerName || "No name"}</span>: {planName(p.tier)}, {p.months} {p.months === 1 ? "month" : "months"}, until {dateIN(p.activeUntil)}
        </p>
        {!p.voided && <Segmented label="What to do" value={mode} onChange={setMode} options={[["correct", "Correct"], ["void", "Void"]]} />}
      </div>

      {mode === "correct" && !p.voided && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Amount paid (₹)">
            <input className={field} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} aria-invalid={amount === ""} />
          </Field>
          <Field label="UTR" optional>
            <input className={`${field} font-mono`} value={utr} maxLength={40} onChange={(e) => setUtr(e.target.value)} />
          </Field>
          <Field label="Paid on">
            <DatePicker className={field} value={paidOn} max={toDateInput(now)} onChange={setPaidOn} />
          </Field>
        </div>
      )}
      {mode === "void" && (
        <p className="max-w-[65ch] text-sm text-muted-2">
          {p.voided
            ? "Restoring counts this payment in the totals again."
            : "Void a payment that was recorded twice or never arrived. It stays in this list, crossed out, and counts towards no total. You can restore it later."}
        </p>
      )}

      <Field label="Why" hint="Kept with the payment and in the audit log.">
        <input className={field} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={mode === "void" && !p.voided ? "Recorded twice" : "Bank statement shows ₹4,900"} />
      </Field>

      <p className="max-w-[65ch] text-xs text-muted-2">
        This changes the payment record only. The owner’s plan and its end date stay as they are. The plan and months can’t be changed here: they set the plan’s dates when it was activated.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {mode === "correct" && !p.voided ? (
          <Button size="sm" disabled={busy || !hasReason || Object.keys(changes).length === 0 || amount === ""} onClick={() => void save()}>
            {busy ? "Saving…" : "Save correction"}
          </Button>
        ) : p.voided ? (
          <Button size="sm" disabled={busy || !hasReason} onClick={() => void toggleVoid()}>{busy ? "Restoring…" : "Restore payment"}</Button>
        ) : (
          <ConfirmButton confirmText={`Void ${rupees(p.amount)}`} disabled={busy || !hasReason} onConfirm={() => void toggleVoid()}>Void payment</ConfirmButton>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Link href={`/audit?target=${id}`} className="ml-auto text-xs font-bold">Audit log</Link>
      </div>
      <Note error={error} />

      {p.history.length > 0 && (
        <div>
          <h4 className="mb-2 text-xs font-bold text-ink">Changes so far</h4>
          <PaymentHistory history={p.history} />
        </div>
      )}
    </div>
  );
}
