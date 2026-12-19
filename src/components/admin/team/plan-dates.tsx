"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmButton, Field, Note, Segmented, field, useAction, useNow } from "@/components/admin/ui";
import { adminFetch, dateIN, istDayStart, toDateInput } from "@/lib/client/admin-api";
import type { AdminPlan } from "@/types/api";
import { planName } from "./labels";
import { DatePicker } from "@/components/ui/date-picker";

const DAY = 86_400_000;
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/**
 * Move a paid plan's end date, or end it now, without a payment (wrong months activated, a goodwill
 * extension, a refund). Before anyone confirms it says what follows, by the Worker's rules: premium
 * follows the new date at once; for a plan that still runs, the next morning the owner is told the new
 * date and caretaker access moves to match; a plan ended now gets no such refresh, so its caretakers
 * keep access until the old date.
 */
export function PlanDates({
  uid,
  plan,
  trialEndsAt,
  team,
  onDone,
  onCancel,
}: {
  uid: string;
  plan: AdminPlan;
  trialEndsAt: number | null;
  /** The owner's caretakers and their access as the buildings hold it now. */
  team: { caretakers: number; until: number | null };
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const now = useNow();
  const running = plan.activeUntil > now;
  const [mode, setMode] = useState<"date" | "now">("date");
  const [date, setDate] = useState(() => toDateInput(running ? plan.activeUntil : now + DAY));
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();

  const ending = mode === "now";
  const target = ending ? now : date ? istDayStart(date) : null;
  const valid = target !== null && (ending || target > now) && target !== plan.activeUntil;
  const name = planName(plan.tier);
  const diff = target !== null && !ending && running ? Math.round((target - plan.activeUntil) / DAY) : null;
  const trialCovers = trialEndsAt !== null && target !== null && trialEndsAt > Math.max(now, target);
  const multi = plan.tier === "MULTI";
  // Caretakers work until buildings.teamUntil. The Worker sets it to the later of the free premium end and a
  // Pro plan's end: the next morning for a plan that still runs, within 15 minutes for one ended now
  // (runEarlyEnds). Until then it holds what it held before. Caretakers are paused, never removed.
  const hasTeam = team.caretakers > 0;
  const accessNow = team.until ?? 0;
  const accessAfter = target !== null ? Math.max(trialEndsAt ?? 0, multi ? target : 0) : 0;
  const caretakerText = `${team.caretakers === 1 ? "Their caretaker" : `Their ${team.caretakers} caretakers`}`;

  const submit = async () => {
    const body = { ...(ending ? { endNow: true } : { activeUntil: target }), reason: reason.trim(), seenUntil: plan.activeUntil };
    if (await run(() => adminFetch(`/users/${encodeURIComponent(uid)}/plan/end`, { method: "PUT", body }))) {
      onDone(ending ? `${name} ended.` : `${name} now runs until ${dateIN(target!)}.`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-2">
          {name} {running ? "runs until" : "ended on"} <span className="font-semibold text-ink">{dateIN(plan.activeUntil)}</span>.
        </p>
        {running && <Segmented label="Change" value={mode} onChange={setMode} options={[["date", "New end date"], ["now", "End now"]]} />}
      </div>

      {!ending && (
        <Field label="New end date" hint="The plan runs until 00:00 India time on this date, like every plan." className="max-w-xs">
          <DatePicker className={field} value={date} min={toDateInput(now + DAY)} required onChange={setDate} />
        </Field>
      )}

      {target !== null && valid && (
        <div className="rounded-xl bg-ink/[0.03] px-3.5 py-3 text-sm">
          <p className="font-semibold text-ink">
            {ending ? `${name} ends now.` : `${name} will run until ${dateIN(target)}`}
            {diff !== null && diff !== 0 && <span className="font-normal text-muted-2"> ({days(Math.abs(diff))} {diff > 0 ? "longer" : "shorter"} than now)</span>}
            {!ending && "."}
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted-2">
            <li>
              Premium features follow the new date straight away.
              {trialCovers && ` Their free premium runs until ${dateIN(trialEndsAt!)}, so premium stays on until then anyway.`}
            </li>
            <li>
              {ending
                ? "The owner isn’t told now. If their free premium is over, the next morning’s run tells them the plan has ended."
                : `The next morning the owner gets “${name} is active until ${dateIN(target)}”.`}
            </li>
            {hasTeam && !ending && accessAfter !== accessNow && (
              <li>
                {caretakerText} can work until {accessNow ? dateIN(accessNow) : "no date"} now; the next morning that moves to {dateIN(accessAfter)}.
              </li>
            )}
            {hasTeam && ending && accessNow > now && (
              <li>
                {accessAfter > now
                  ? `${caretakerText} keep${team.caretakers === 1 ? "s" : ""} working until ${dateIN(accessAfter)}, when the free premium ends.`
                  : `Within 15 minutes ${team.caretakers === 1 ? "their caretaker is" : "their caretakers are"} paused. They stay set up on the building and work again if Pro is activated.`}
              </li>
            )}
            <li>Payment records don’t change. To fix the money, use Payments &amp; revenue.</li>
          </ul>
        </div>
      )}

      <Field label="Why" hint="Kept on the plan and in the audit log.">
        <input className={field} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={ending ? "Refunded on 14 Dec" : "Activated 3 months, paid for 2"} />
      </Field>

      <div className="flex flex-wrap items-center gap-2">
        <ConfirmButton
          confirmText={ending ? `End ${name} now` : `Change to ${target ? dateIN(target) : "…"}`}
          disabled={busy || !valid || reason.trim().length < 3}
          onConfirm={() => void submit()}
        >
          {ending ? "End plan now" : "Change end date"}
        </ConfirmButton>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      <Note error={error} />
    </div>
  );
}
