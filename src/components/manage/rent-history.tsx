"use client";

import { Check, History, X } from "lucide-react";
import { useState } from "react";
import { AppDialog } from "@/components/ui/app-dialog";
import { type Tenancy, monthLabel } from "@/lib/manage/models";
import { everUndone, historyLabel, rentChangeLine, rentChangesOf } from "@/lib/manage/rent-history";

/**
 * "History · 2 changes" under a month's rent, opening every Mark paid and Undo of that month.
 * Nothing shows for a month that was never changed. It takes only what it shows (no Manage
 * context), so the tenant's own screens can use it too; `caretakers` is the building's uid → name.
 */
export function RentHistoryButton({ tenancy, month, caretakers }: { tenancy: Pick<Tenancy, "rentLog" | "ownerId">; month: string; caretakers: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const changes = rentChangesOf(tenancy, month);
  if (changes.length === 0) return null;
  // A month whose payment was taken back is worth a second look.
  const undone = everUndone(changes);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`mt-0.5 flex items-center gap-1 rounded-md text-xs font-bold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${undone ? "text-brand-dark" : "text-muted-2 hover:text-ink"}`}
      >
        <History className="size-3.5" aria-hidden /> {historyLabel(changes.length)}
        {undone && <span className="sr-only">, a payment was undone</span>}
      </button>
      {open && (
        <AppDialog open onClose={() => setOpen(false)} title={`Rent history · ${monthLabel(month)}`} description="Every Mark paid and Undo, newest first. These can’t be edited or removed.">
          <ol className="mt-4 space-y-2.5 text-sm">
            {[...changes].reverse().map((c, i) => (
              <li key={`${c.at}-${i}`} className={`flex items-start gap-2.5 font-semibold ${c.paid ? "text-ink" : "text-brand-dark"}`}>
                {c.paid ? <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden /> : <X className="mt-0.5 size-4 shrink-0" aria-hidden />}
                <span className="min-w-0">{rentChangeLine(c, tenancy.ownerId, caretakers)}</span>
              </li>
            ))}
          </ol>
        </AppDialog>
      )}
    </>
  );
}
