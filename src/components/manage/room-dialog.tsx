"use client";

import { useState } from "react";
import { Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { type Building, KIND_UNIT_TYPES, MAX_FLOOR, MAX_ROOMS_PER_FLOOR, type PropertyTypeCode, UNIT_SIZES, type Unit, digitsOf, sequenceNumbers } from "@/lib/manage/models";
import { useManage, useManageAction } from "./manage-context";
import { RupeeField, TYPE_LABEL, floorLabel, sizeLabel } from "./ui";

/**
 * Adds rooms to a floor (one, or a run like 101–106 that share a size and rent), or edits one room.
 * Mounted only while open, so it always starts from what is saved.
 */
export function RoomDialog({
  building,
  unit,
  floor,
  addedOnFloor = {},
  onClose,
}: {
  building: Building;
  /** The room to edit; omitted to add rooms. */
  unit?: Unit;
  /** The floor to start on when adding. */
  floor?: number;
  /** Rooms already added per floor, to say how the floor plan stands. */
  addedOnFloor?: Record<number, number>;
  onClose: () => void;
}) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const types = KIND_UNIT_TYPES[building.kind];
  const flats = building.kind === "FLATS";
  const [f, setF] = useState(() => ({
    floor: unit?.floor ?? floor ?? building.floors[0]?.floor ?? 0,
    number: unit?.number ?? "",
    count: 1,
    type: unit?.type ?? types[0],
    size: unit?.size ?? UNIT_SIZES[types[0]][flats ? 0 : 1],
    rent: unit?.rent ?? (null as number | null),
    deposit: unit?.deposit ?? (null as number | null),
  }));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));

  const planned = building.floors.map((x) => x.floor);
  const floorOptions = planned.length > 0 ? [...new Set([...planned, f.floor])].sort((a, b) => a - b) : Array.from({ length: MAX_FLOOR + 1 }, (_, i) => i);
  const numbers = f.number.trim() ? sequenceNumbers(f.number, f.count) : [];
  const plannedHere = building.floors.find((x) => x.floor === f.floor)?.rooms;
  const addedHere = addedOnFloor[f.floor] ?? 0;
  const noun = f.type === "FLAT" ? "flat" : "room";
  const ready = f.number.trim() !== "" && (f.rent ?? 0) > 0;

  const save = async () => {
    if (!ready || f.rent === null) return;
    const base = { floor: f.floor, type: f.type, size: f.size, rent: f.rent, deposit: f.deposit };
    const ok = unit
      ? await run(() => repo.saveUnit(unit, { ...base, number: f.number }), "Room saved.")
      : await run(() => repo.addUnits(building, { ...base, numbers }), numbers.length === 1 ? `${noun === "flat" ? "Flat" : "Room"} ${numbers[0]} added.` : `${numbers.length} ${noun}s added.`);
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={unit ? `Edit ${noun} ${unit.number}` : flats ? "Add flats or rooms" : "Add rooms"} description={building.name} wide>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Floor">
          <select className={field} value={f.floor} onChange={(e) => set({ floor: Number(e.target.value) })}>
            {floorOptions.map((n) => <option key={n} value={n}>{floorLabel(n)}</option>)}
          </select>
        </Field>
        {types.length > 1 ? (
          <Field label="Type">
            <select className={field} value={f.type} onChange={(e) => { const type = e.target.value as PropertyTypeCode; set({ type, size: UNIT_SIZES[type][0] }); }}>
              {types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
          </Field>
        ) : (
          <span className="hidden sm:block" />
        )}
        <Field label={unit ? `${noun === "flat" ? "Flat" : "Room"} number` : `First ${noun} number`}>
          <input className={field} maxLength={12} placeholder="e.g. 101" autoFocus value={f.number} onChange={(e) => set({ number: e.target.value })} />
        </Field>
        {!unit && (
          <Field label={`How many ${noun}s`} hint={numbers.length > 1 ? `Adds ${numbers.slice(0, 4).join(", ")}${numbers.length > 4 ? ` … ${numbers.at(-1)}` : ""}` : "Numbered in a run from the first one."}>
            <input className={`${field} tabular-nums`} inputMode="numeric" value={f.count} onChange={(e) => set({ count: Math.min(MAX_ROOMS_PER_FLOOR, Math.max(1, Number(digitsOf(e.target.value, 2)) || 1)) })} />
          </Field>
        )}
        <Field label={f.type === "PG_HOSTEL" ? "Sharing" : "Size"} hint={unit && f.type === "PG_HOSTEL" ? "A bed can only be removed while it is vacant." : undefined}>
          <select className={field} value={f.size} onChange={(e) => set({ size: e.target.value })}>
            {UNIT_SIZES[f.type].map((s) => <option key={s} value={s}>{sizeLabel(s)}</option>)}
          </select>
        </Field>
        <Field label={f.type === "PG_HOSTEL" ? "Rent per bed, a month" : "Rent a month"}>
          <RupeeField value={f.rent} onChange={(rent) => set({ rent })} placeholder="e.g. 8,000" />
        </Field>
        <Field label="Deposit" hint="Optional.">
          <RupeeField value={f.deposit} onChange={(deposit) => set({ deposit })} placeholder="e.g. 16,000" />
        </Field>
        {!unit && plannedHere !== undefined && (
          <p className={`self-end text-xs ${addedHere + numbers.length > plannedHere ? "font-semibold text-warn" : "text-muted-2"}`}>
            {addedHere} of {plannedHere} planned on this floor already added{addedHere + numbers.length > plannedHere ? "; this goes past the plan." : "."}
          </p>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={!ready}>{unit ? "Save" : numbers.length > 1 ? `Add ${numbers.length} ${noun}s` : `Add ${noun}`}</Button>
        </div>
      </form>
    </AppDialog>
  );
}
