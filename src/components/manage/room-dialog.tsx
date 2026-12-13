"use client";

import { useState } from "react";
import { Select } from "@/components/admin/select";
import { Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { type Building, KIND_UNIT_TYPES, MAX_FLOOR, MAX_RENT, MAX_ROOMS_PER_FLOOR, UNIT_SIZES, type Unit, sequenceNumbers } from "@/lib/manage/models";
import { nextRoomNumber, roomsMissing } from "@/lib/manage/room-plan";
import { DialogActions, Stepper, useFormCheck } from "./dialog-form";
import { useManage, useManageAction } from "./manage-context";
import { Problem, RupeeField, TYPE_LABEL, floorLabel, rupees, sizeLabel } from "./ui";

const sameNumber = (s: string) => s.trim().toLowerCase();
const ROW = ["", "grid gap-4", "grid gap-4 sm:grid-cols-2", "grid gap-4 sm:grid-cols-3"];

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
  const { repo, data } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const types = KIND_UNIT_TYPES[building.kind];
  const flats = building.kind === "FLATS";
  // The property's rooms as they stand; the list is live, so a room added elsewhere counts at once.
  const rooms = (data?.units ?? []).filter((u) => u.unit.buildingId === building.id).map((u) => u.unit);
  const plannedOn = (n: number) => building.floors.find((x) => x.floor === n)?.rooms;
  const addedOn = (n: number) => (data ? rooms.filter((r) => r.floor === n).length : (addedOnFloor[n] ?? 0));
  /** What a floor's new rooms start with, from its plan: the first free number and how many are still missing. */
  const suggested = (n: number) => {
    const count = Math.min(MAX_ROOMS_PER_FLOOR, roomsMissing(plannedOn(n), addedOn(n)));
    return {
      number: nextRoomNumber(n, rooms.filter((r) => r.floor === n).map((r) => r.number), rooms.map((r) => r.number), count),
      count,
    };
  };
  const [f, setF] = useState(() => {
    const start = unit?.floor ?? floor ?? building.floors[0]?.floor ?? 0;
    return {
      floor: start,
      number: unit?.number ?? "",
      count: 1,
      ...(unit ? {} : suggested(start)),
      type: unit?.type ?? types[0],
      size: unit?.size ?? UNIT_SIZES[types[0]][flats ? 0 : 1],
      rent: unit?.rent ?? (null as number | null),
      deposit: unit?.deposit ?? (null as number | null),
    };
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  // What the person set themselves is theirs: another floor's suggestion never replaces it.
  const [own, setOwn] = useState({ number: false, count: false });
  const setFloor = (n: number) => {
    if (unit) return set({ floor: n });
    const s = suggested(n);
    set({ floor: n, ...(own.number ? {} : { number: s.number }), ...(own.count ? {} : { count: s.count }) });
  };

  const planned = building.floors.map((x) => x.floor);
  const floorOptions = planned.length > 0 ? [...new Set([...planned, f.floor])].sort((a, b) => a - b) : Array.from({ length: MAX_FLOOR + 1 }, (_, i) => i);
  const numbers = f.number.trim() ? sequenceNumbers(f.number, f.count) : [];
  const plannedHere = plannedOn(f.floor);
  const addedHere = addedOn(f.floor);
  const pastPlan = plannedHere !== undefined && addedHere + numbers.length > plannedHere;
  const noun = f.type === "FLAT" ? "flat" : "room";
  const Noun = noun === "flat" ? "Flat" : "Room";

  // A number already used in this property is said as soon as it is typed; what is missing, once they try to save.
  const taken = new Set((data?.units ?? []).filter((u) => u.unit.buildingId === building.id && u.unit.id !== unit?.id).map((u) => sameNumber(u.unit.number)));
  const clash = numbers.find((n) => taken.has(sameNumber(n)));
  const errors = {
    number: clash !== undefined ? `${Noun} ${clash} is already in this property.` : checked && numbers.length === 0 ? `Give the ${noun} a number.` : undefined,
    // Too much is said as it is typed; nothing at all, once they try to save.
    rent: (f.rent ?? 0) > MAX_RENT ? `Rent can’t be more than ${rupees(MAX_RENT)} a month.` : checked && !((f.rent ?? 0) > 0) ? "Enter the monthly rent." : undefined,
    deposit: (f.deposit ?? 0) > MAX_RENT ? `A deposit can’t be more than ${rupees(MAX_RENT)}.` : undefined,
  };

  const save = async () => {
    if (numbers.length === 0 || clash !== undefined || f.rent === null || f.rent <= 0 || f.rent > MAX_RENT || (f.deposit ?? 0) > MAX_RENT) return refuse();
    const base = { floor: f.floor, type: f.type, size: f.size, rent: f.rent, deposit: f.deposit };
    const ok = unit
      ? await run(() => repo.saveUnit(unit, { ...base, number: f.number }), `${Noun} saved.`)
      : await run(() => repo.addUnits(building, { ...base, numbers }), numbers.length === 1 ? `${Noun} ${numbers[0]} added.` : `${numbers.length} ${noun}s added.`);
    if (ok) onClose();
  };

  const floorField = (
    <Field key="floor" label="Floor">
      <Select value={String(f.floor)} onChange={(v) => setFloor(Number(v))} options={floorOptions.map((n) => [String(n), floorLabel(n)] as const)} />
    </Field>
  );
  const typeField = (
    <Field key="type" label="Type">
      <Select value={f.type} onChange={(type) => set({ type, size: UNIT_SIZES[type][0] })} options={types.map((t) => [t, TYPE_LABEL[t]] as const)} />
    </Field>
  );
  const sizeField = (
    <Field key="size" label={f.type === "PG_HOSTEL" ? "Sharing" : "Size"} hint={unit && f.type === "PG_HOSTEL" ? "A bed can only be removed while it is vacant." : undefined}>
      <Select value={f.size} onChange={(size) => set({ size })} options={UNIT_SIZES[f.type].map((s) => [s, sizeLabel(s)] as const)} />
    </Field>
  );
  const numberField = (
    <Field key="number" label={unit ? `${Noun} number` : `First ${noun} number`}>
      <input
        className={field}
        maxLength={12}
        placeholder="e.g. 101"
        autoFocus
        autoComplete="off"
        value={f.number}
        onChange={(e) => {
          set({ number: e.target.value });
          // Cleared again, the box is free for the next floor's suggestion.
          setOwn((o) => ({ ...o, number: e.target.value.trim() !== "" }));
        }}
        aria-invalid={!!errors.number || undefined}
      />
      <Problem>{errors.number}</Problem>
    </Field>
  );
  // Not a <Field>: a label around three controls would press − when its text is tapped.
  const countField = (
    <div key="count">
      <label htmlFor="room-count" className="mb-1 block text-xs font-bold text-ink">How many {noun}s</label>
      <Stepper
        id="room-count"
        value={f.count}
        onChange={(count) => {
          set({ count });
          setOwn((o) => ({ ...o, count: true }));
        }}
        max={MAX_ROOMS_PER_FLOOR}
        noun={noun}
      />
    </div>
  );
  // Which fields share a line, so no line is left half empty: a PG has one type, an edit has no count.
  const multi = types.length > 1;
  const top = unit ? (multi ? [floorField, typeField] : [floorField, numberField]) : multi ? [floorField, typeField, sizeField] : [floorField, sizeField];
  const middle = unit ? (multi ? [numberField, sizeField] : [sizeField]) : [numberField, countField];

  return (
    <AppDialog open onClose={onClose} title={unit ? `Edit ${noun} ${unit.number}` : flats ? "Add flats or rooms" : "Add rooms"} description={building.name} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className={ROW[top.length]}>{top}</div>
        <div className={unit ? ROW[middle.length] : "grid grid-cols-2 gap-4"}>{middle}</div>
        {!unit && (
          <p className="-mt-2 text-xs text-muted-2" aria-live="polite">
            {numbers.length > 1 ? (
              <>Adds <span className="font-semibold text-ink">{numbers.slice(0, 4).join(", ")}{numbers.length > 4 ? ` … ${numbers.at(-1)}` : ""}</span>, all with the {f.type === "PG_HOSTEL" ? "sharing" : "size"} and rent set here.</>
            ) : (
              <>To add several at once, raise the count: they are numbered in a run from the first one.</>
            )}
            {plannedHere !== undefined && (
              <span className={`block ${pastPlan ? "font-semibold text-warn" : ""}`}>
                {floorLabel(f.floor)}: {addedHere} of {plannedHere} planned already added{pastPlan ? "; this goes past the plan." : "."}
              </span>
            )}
          </p>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label={f.type === "PG_HOSTEL" ? "Rent per bed, a month" : "Rent a month"}>
            <RupeeField value={f.rent} onChange={(rent) => set({ rent })} placeholder="e.g. 8,000" invalid={!!errors.rent} />
            <Problem>{errors.rent}</Problem>
          </Field>
          <Field label="Deposit" optional>
            <RupeeField value={f.deposit} onChange={(deposit) => set({ deposit })} placeholder="e.g. 16,000" invalid={!!errors.deposit} />
            <Problem>{errors.deposit}</Problem>
          </Field>
        </div>
        <DialogActions onClose={onClose} busy={busy}>{unit ? "Save" : numbers.length > 1 ? `Add ${numbers.length} ${noun}s` : `Add ${noun}`}</DialogActions>
      </form>
    </AppDialog>
  );
}
