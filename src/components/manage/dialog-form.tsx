"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { field } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";

/**
 * For a short form that checks itself when saved: the save button stays usable, `checked` turns
 * the error messages on, and `refuse()` puts the cursor in the first field that needs fixing.
 */
export function useFormCheck() {
  const form = useRef<HTMLFormElement>(null);
  const [checked, setChecked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    // data-invalid is for controls that can't carry aria-invalid (a radio, a plain button).
    if (attempt > 0) form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
  }, [attempt]);
  const refuse = () => {
    setChecked(true);
    setAttempt((n) => n + 1);
  };
  return { form, checked, refuse };
}

/** The closing row of a dialog form: side by side and full width on a phone, at the right on a wider screen. */
export const DialogActions = ({ onClose, busy, cancel = "Cancel", children }: { onClose: () => void; busy: boolean; cancel?: string; children: React.ReactNode }) => (
  <div className="flex justify-end gap-2 border-t border-ink/[0.07] pt-4">
    <Button size="sm" variant="ghost" className="max-sm:flex-1" onClick={onClose}>{cancel}</Button>
    <Button type="submit" size="sm" className="max-sm:flex-1" loading={busy}>{children}</Button>
  </div>
);

/** A small whole number: typed, or stepped with − and +. `noun` names what is counted ("room"). */
export function Stepper({ id, value, onChange, min = 1, max, noun }: { id?: string; value: number; onChange: (n: number) => void; min?: number; max: number; noun: string }) {
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <span className="flex items-center gap-1.5">
      <Button size="icon-sm" variant="neutral" className="size-10 rounded-xl" aria-label={`One ${noun} fewer`} disabled={value <= min} onClick={() => onChange(clamp(value - 1))}>
        <Minus aria-hidden />
      </Button>
      <input
        id={id}
        className={cn(field, "w-14 px-1 text-center font-semibold tabular-nums")}
        inputMode="numeric"
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, "").slice(0, String(max).length)) || min))}
      />
      <Button size="icon-sm" variant="neutral" className="size-10 rounded-xl" aria-label={`One ${noun} more`} disabled={value >= max} onClick={() => onChange(clamp(value + 1))}>
        <Plus aria-hidden />
      </Button>
    </span>
  );
}
