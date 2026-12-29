"use client";

import { BadgeCheck } from "lucide-react";
import { useState } from "react";
import { Field, Note, field, useAction } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { TICK_NOTE_MAX, TICK_NOTE_NEEDED, tickBody, tickNoteProblem } from "./tick-note";

/**
 * "How was this place confirmed?": the one field every screen shows when the "Verified by EasyStay"
 * tick is being given. `error` is the refusal for a missing note, shown under the field.
 */
export function TickNoteField({ value, onChange, error, id, autoFocus, className }: { value: string; onChange: (v: string) => void; error?: string | null; id?: string; autoFocus?: boolean; className?: string }) {
  return (
    <Field label="How was this place confirmed?" hint="A visit, or a call with the owner. Kept in the audit log." error={error} className={className}>
      <input id={id} className={field} maxLength={TICK_NOTE_MAX} required autoComplete="off" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/**
 * The tick of a listing or a property that is already saved, on or off. Taking it off is one step.
 * Giving it first asks how the place was confirmed, and nothing is sent until that is filled in.
 * `save` gets the body to PUT: { verified: false } or { verified: true, note }.
 */
export function TickSwitch({ on, about, save }: { on: boolean; about: string; save: (body: Record<string, unknown>) => Promise<void> }) {
  const act = useAction();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const send = (verified: boolean) =>
    act.run(async () => {
      setProblem(null);
      try {
        await save(tickBody(verified, note));
        setAsking(false);
        setNote("");
      } catch (e) {
        setProblem(tickNoteProblem(e));
        throw e;
      }
    }, verified ? "Seekers now see the green tick." : "Tick removed.");
  return (
    <div>
      <label className="flex cursor-pointer gap-2.5 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={on || asking}
          disabled={act.busy}
          onChange={(e) => {
            setProblem(null);
            if (on) void send(false);
            else setAsking(e.target.checked);
          }}
        />
        <span>
          <span className="flex items-center gap-1 font-bold">
            Verified by EasyStay <BadgeCheck className="size-4 fill-ok text-white" aria-hidden />
          </span>
          <span className="block max-w-[60ch] text-muted-2">{about}</span>
        </span>
      </label>
      {asking && !on && (
        <form
          noValidate
          className="mt-3 max-w-xl"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim()) void send(true);
            else setProblem(TICK_NOTE_NEEDED);
          }}
        >
          <TickNoteField value={note} onChange={setNote} error={problem} autoFocus />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" loading={act.busy}>Give the green tick</Button>
            <Button size="sm" variant="ghost" disabled={act.busy} onClick={() => { setAsking(false); setProblem(null); }}>Cancel</Button>
            <span className="text-xs text-muted-2">Not given yet: seekers see the tick once this is saved.</span>
          </div>
        </form>
      )}
      <Note error={problem ? null : act.error} done={act.done} />
    </div>
  );
}
