"use client";

import { cn } from "cn";
import { field } from "@/components/admin/ui";
import { MAX_GATE_NOTE, formatGate, formatRange, parseGate, parseRange } from "@/lib/manage/time-text";

/** One time of day from the browser's own picker. `value` is the picker's "HH:MM", empty when no time is picked. */
export function TimeField({ value, onChange, label, disabled, className }: { value: string; onChange: (value: string) => void; label: string; disabled?: boolean; className?: string }) {
  return <input type="time" className={cn(field, "min-w-0 disabled:cursor-not-allowed disabled:opacity-60", className)} aria-label={label} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} />;
}

const caption = "mb-1 block text-[11px] font-semibold text-muted-2";

/**
 * Text typed before there were pickers that they can't read ("after prayers", "8ish"). It stays
 * exactly as saved until a time is picked, or it is removed here.
 */
const Kept = ({ text, onRemove, disabled }: { text: string; onRemove: () => void; disabled?: boolean }) => (
  <span className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-xs text-muted-2">
    <span className="min-w-0 break-words">
      Saved as <span className="font-semibold text-ink">“{text}”</span>. It stays until you pick a time.
    </span>
    {!disabled && (
      <button type="button" onClick={onRemove} className="rounded font-bold text-brand-dark underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        Remove
      </button>
    )}
  </span>
);

/**
 * When a meal is served: a time, or a range with "To". `text` is what is stored and shown as it is
 * ("8:00 AM", "8:00 AM – 9:30 AM"); the pickers are read from it, so there is nothing else to keep
 * in step. `label` names the meal for a screen reader ("Breakfast on Monday").
 */
export function MealTimeField({ text, onChange, label, disabled }: { text: string; onChange: (text: string) => void; label: string; disabled?: boolean }) {
  const range = parseRange(text);
  const kept = text.trim() !== "" && !range;
  const from = range?.from ?? "";
  return (
    <div className="min-w-0">
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className={caption}>From</span>
          <TimeField
            label={`${label}: served from`}
            disabled={disabled}
            value={from}
            onChange={(v) => {
              if (v !== "") onChange(formatRange(v, range?.to ?? null));
              // An emptied picker (also one segment cleared to retype it) clears the time only when
              // nothing hangs on it: never the "To" time, nor text it couldn't read.
              else if (!kept && !range?.to) onChange("");
            }}
          />
        </label>
        <label className="block min-w-0">
          <span className={caption}>To (optional)</span>
          <TimeField label={`${label}: served until`} disabled={disabled || from === ""} value={range?.to ?? ""} onChange={(v) => from !== "" && onChange(formatRange(from, v || null))} />
        </label>
      </div>
      {kept && <Kept text={text} disabled={disabled} onRemove={() => onChange("")} />}
      {range?.to && !disabled && (
        <button type="button" onClick={() => onChange("")} className="mt-1 text-xs font-semibold text-muted-2 hover:text-ink">
          Clear time
        </button>
      )}
    </div>
  );
}

/**
 * When the gate closes, with room for a few words ("ring the warden after"). Stored as one line the
 * app shows as it is: "10:30 PM", or "10:30 PM · ring the warden after". The note goes with a
 * time, so its box opens once one is picked.
 */
export function GateTimeField({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  const gate = parseGate(text);
  const kept = text.trim() !== "" && !gate;
  return (
    <div className="min-w-0">
      <div className="grid gap-2 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
        <TimeField
          label="The gate closes at"
          value={gate?.time ?? ""}
          onChange={(v) => {
            if (v !== "") onChange(formatGate(v, gate?.note ?? ""));
            // Keeps the note while the hour is retyped; "Clear time" removes both.
            else if (!kept && !gate?.note) onChange("");
          }}
        />
        <input
          className={`${field} disabled:cursor-not-allowed disabled:opacity-60`}
          aria-label="A note about the gate"
          maxLength={MAX_GATE_NOTE}
          disabled={!gate}
          placeholder={gate ? "Note, e.g. ring the warden after" : "Pick the time to add a note"}
          value={gate?.note ?? ""}
          onChange={(e) => gate && onChange(formatGate(gate.time, e.target.value))}
        />
      </div>
      {kept && <Kept text={text} onRemove={() => onChange("")} />}
      {gate?.note && (
        <button type="button" onClick={() => onChange("")} className="mt-1 text-xs font-semibold text-muted-2 hover:text-ink">
          Clear time and note
        </button>
      )}
    </div>
  );
}
