"use client";

import { useState } from "react";
import { Clock3 } from "lucide-react";
import { cn } from "cn";
import { field } from "@/components/admin/ui";
import { CLOCK_HOURS, type ClockParts, MAX_GATE_NOTE, formatGate, formatRange, joinTime, minuteOptions, parseGate, parseRange, splitTime } from "@/lib/manage/time-text";

const part =
  "h-8 shrink-0 cursor-pointer appearance-none rounded-md bg-transparent px-0 text-center text-sm font-semibold tabular-nums text-ink outline-none [text-align-last:center] hover:bg-ink/[0.04] focus-visible:bg-coral/10 focus-visible:ring-2 focus-visible:ring-coral/40 disabled:cursor-not-allowed disabled:hover:bg-transparent";
/** A part still to pick once the others are: tinted, so a time without AM or PM isn't left half done. */
const missing = "bg-coral/10 text-brand-dark";

/**
 * One time of day as hour, minutes (every 5) and AM or PM, the same in every browser: a native
 * time input shows 24 hours or 12 depending on the device's language. `value` is "HH:MM" on the
 * 24-hour clock, empty when no time is picked; it changes only once all three parts are picked,
 * and a part set back to "--" empties it.
 */
export function TimeField({ value, onChange, label, disabled, className }: { value: string; onChange: (value: string) => void; label: string; disabled?: boolean; className?: string }) {
  const [draft, setDraft] = useState<ClockParts>(() => splitTime(value));
  // A new value from outside (loaded, cleared) replaces what is picked; the one this field just sent doesn't.
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== joinTime(draft)) setDraft(splitTime(value));
  }
  const started = draft.hour !== "" || draft.minute !== "" || draft.period !== "";
  const pick = (key: keyof ClockParts, v: string) => {
    const next = { ...draft, [key]: v };
    // An hour picked first starts on the hour.
    if (key === "hour" && v !== "" && next.minute === "") next.minute = "00";
    setDraft(next);
    const out = joinTime(next);
    if (out !== value) onChange(out);
  };
  const select = (key: keyof ClockParts, name: string, options: string[], width: string) => (
    <select aria-label={`${label}: ${name}`} disabled={disabled} value={draft[key]} onChange={(e) => pick(key, e.target.value)} className={cn(part, width, started && draft[key] === "" && missing)}>
      <option value="">--</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  );
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        field,
        "flex min-w-0 items-center gap-0.5 px-2 focus-within:border-coral/60 focus-within:bg-white focus-within:ring-4 focus-within:ring-coral/15",
        disabled && "cursor-not-allowed opacity-60",
        className,
      )}
    >
      <Clock3 aria-hidden className="mr-1 size-4 shrink-0 text-muted-2" />
      {select("hour", "hour", CLOCK_HOURS, "w-9")}
      <span aria-hidden className="font-semibold text-muted-2">
        :
      </span>
      {select("minute", "minutes", minuteOptions(draft.minute), "w-9")}
      {select("period", "AM or PM", ["AM", "PM"], "ml-0.5 w-11")}
    </div>
  );
}

const caption = "block text-[11px] font-semibold text-muted-2";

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
      {/* One row each: two pickers side by side don't fit the menu's narrow column. */}
      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-x-2 gap-y-2">
        <span aria-hidden className={caption}>
          From
        </span>
        <TimeField
          label={`${label}: served from`}
          disabled={disabled}
          value={from}
          onChange={(v) => {
            if (v !== "") onChange(formatRange(v, range?.to ?? null));
            // A picker set back to "--" clears the time only when nothing hangs on it: never the
            // "To" time, nor text it couldn't read.
            else if (!kept && !range?.to) onChange("");
          }}
        />
        <span aria-hidden className={caption}>
          To
        </span>
        <TimeField label={`${label}: served until (optional)`} disabled={disabled || from === ""} value={range?.to ?? ""} onChange={(v) => from !== "" && onChange(formatRange(from, v || null))} />
      </div>
      {kept && <Kept text={text} disabled={disabled} onRemove={() => onChange("")} />}
      {range && !disabled && (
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
      <div className="grid gap-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <TimeField
          label="The gate closes at"
          value={gate?.time ?? ""}
          onChange={(v) => {
            if (v !== "") onChange(formatGate(v, gate?.note ?? ""));
            // Keeps the note while a part is picked again; "Clear time and note" removes both.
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
      {gate && (
        <button type="button" onClick={() => onChange("")} className="mt-1 text-xs font-semibold text-muted-2 hover:text-ink">
          {gate.note ? "Clear time and note" : "Clear time"}
        </button>
      )}
    </div>
  );
}
