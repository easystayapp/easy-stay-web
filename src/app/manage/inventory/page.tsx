"use client";

import { Armchair, Plus, Wrench } from "lucide-react";
import { Fragment, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { DialogActions, Stepper, useFormCheck } from "@/components/manage/dialog-form";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, ITEM_LABEL, LiveNote, useLiveRetry } from "@/components/manage/premium-ui";
import { Problem, RupeeField, Table, Toolbar, buildingOptions, dateIN, fromDateInput, rupees, td, toDateInput, useWide } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { DAY_MS, unitName } from "@/lib/manage/models";
import { ITEM_KINDS, type InventoryItem, type ItemKind, MAX_EXPENSE_AMOUNT, SERVICE_INTERVALS, itemInputValid, nextServiceAt, serviceDueWithin } from "@/lib/manage/premium";
import type { BuildingView, Dashboard } from "@/lib/manage/views";
import { DatePicker } from "@/components/ui/date-picker";

const INTERVAL_LABEL: Record<number, string> = { 0: "No service needed", 90: "Every 3 months", 182: "Every 6 months", 365: "Once a year" };
const itemTitle = (i: InventoryItem) => `${ITEM_LABEL[i.kind]}${i.name ? ` · ${i.name}` : ""}`;
const intervalOf = (i: InventoryItem) => INTERVAL_LABEL[i.serviceEveryDays] ?? `Every ${i.serviceEveryDays} days`;

/** The kind in bold with how many, the make or note underneath. */
function ItemName({ i, place }: { i: InventoryItem; place?: string }) {
  return (
    <span className="block min-w-0">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
        {ITEM_LABEL[i.kind]}
        {i.count > 1 && <Pill>× {i.count}</Pill>}
      </span>
      {i.name && <span className="block text-xs text-muted-2">{i.name}</span>}
      {place && <span className="block text-xs text-muted-2">{place}</span>}
    </span>
  );
}

/** "Overdue" or "In 10 days", only when a service is due within two weeks. */
function DuePill({ i, now }: { i: InventoryItem; now: number }) {
  const next = nextServiceAt(i);
  if (next === null || !serviceDueWithin(i, now, 14)) return null;
  return next <= now ? <Pill tone="red">Overdue</Pill> : <Pill tone="amber">In {Math.max(1, Math.ceil((next - now) / DAY_MS))} days</Pill>;
}

/** Serviced (when it has a schedule), Edit and Delete, the same on the table and the lists. */
function ItemActions({ i, locked, onEdit, onService }: { i: InventoryItem; locked: boolean; onEdit: () => void; onService: () => void }) {
  const { tools, owns } = useManage();
  const { busy, run } = useManageAction();
  return (
    <>
      {nextServiceAt(i) !== null && <Button size="xs" variant="soft" disabled={locked} onClick={onService}>Serviced</Button>}
      <Button size="xs" variant="neutral" disabled={locked} aria-label={`Edit ${itemTitle(i)}`} onClick={onEdit}>Edit</Button>
      {owns(i) && <ConfirmButton size="xs" confirmText="Yes, delete" disabled={busy} onConfirm={() => void run(() => tools.deleteItem(i.id), "Item deleted.")}>Delete</ConfirmButton>}
    </>
  );
}

export default function Inventory() {
  return (
    <PremiumScreen title="Inventory" description="What is in each room, and when it needs a service.">
      {(d, locked) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            Inventory belongs to a property’s rooms.
            <span className="mt-5 flex justify-center"><ButtonLink href="/manage/properties" size="sm">Go to properties</ButtonLink></span>
          </EmptyState>
        ) : (
          <Body d={d} locked={locked} />
        )
      }
    </PremiumScreen>
  );
}

function Body({ d, locked }: { d: Dashboard; locked: boolean }) {
  const { tools, scope, scopeKey, now } = useManage();
  const live = useLiveRetry<InventoryItem[]>((onData, onError) => tools.observeInventory(scope, onData, onError), `inventory:${scopeKey}`);
  const [building, setBuilding] = useState("");
  const [editing, setEditing] = useState<InventoryItem | "new" | null>(null);
  const [servicing, setServicing] = useState<InventoryItem | null>(null);
  // Only the layout in use is built (table from 42rem of room, cards below it).
  const [box, wide] = useWide(42);
  const all = (live.data ?? []).filter((i) => !building || i.buildingId === building);
  const due = all.filter((i) => serviceDueWithin(i, now, 14)).sort((a, b) => (nextServiceAt(a) ?? 0) - (nextServiceAt(b) ?? 0));
  const shown = d.buildings.filter((b) => !building || b.building.id === building);
  // For the table: property by property, the whole-property things first, then room by room.
  const placeKey = (i: InventoryItem) => {
    const bi = d.buildings.findIndex((b) => b.building.id === i.buildingId);
    const ui = i.unitId && bi >= 0 ? d.buildings[bi].units.findIndex((u) => u.unit.id === i.unitId) : -1;
    return (bi < 0 ? 9999 : bi) * 10000 + ui + 1;
  };
  const sorted = [...all].sort((a, b) => placeKey(a) - placeKey(b) || itemTitle(a).localeCompare(itemTitle(b)));
  const placeOf = (i: InventoryItem) => {
    const b = d.buildings.find((x) => x.building.id === i.buildingId);
    const u = i.unitId ? b?.units.find((x) => x.unit.id === i.unitId) : null;
    return `${b?.building.name ?? "Property removed"} · ${u ? unitName(u.unit) : "Whole property"}`;
  };

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">
          {all.reduce((n, i) => n + i.count, 0)} things in {new Set(all.map((i) => i.unitId ?? i.buildingId)).size} places
          {due.length > 0 && <> · <span className="font-semibold text-brand">{due.length === 1 ? "1 service due" : `${due.length} services due`}</span></>}
        </p>
        <span className="flex w-full items-center gap-2 sm:w-auto">
          <span className="min-w-0 flex-1 empty:hidden sm:flex-none"><BuildingSelect d={d} value={building} onChange={setBuilding} /></span>
          <Button size="sm" className="shrink-0" disabled={locked} onClick={() => setEditing("new")}><Plus aria-hidden /> Add item</Button>
        </span>
      </Toolbar>
      <LiveNote live={live} what="the inventory" />
      {live.data !== null && all.length === 0 && <EmptyState title="Nothing listed yet">Add the beds, ACs, geysers and purifiers. EasyStay reminds you when a service is due.</EmptyState>}

      {/* Tables where there is room for them; the grouped lists on a phone or a narrow column. */}
      <div ref={box} className="@container">
      {wide && (
        <div className="space-y-4">
          {due.length > 0 && (
            <section className="admin-card overflow-hidden rounded-2xl border-star/30">
              <CardHead title="Service due" icon={Wrench} tint="#b45309" right={<span className="text-xs text-muted-2">in the next two weeks</span>} />
              <Table head={["Item", "Next service", "Actions"]} min="36rem">
                {due.map((i) => <ItemRow key={i.id} i={i} place={placeOf(i)} locked={locked} onEdit={() => setEditing(i)} onService={() => setServicing(i)} />)}
              </Table>
            </section>
          )}
          {all.length > 0 && (
            <section className="admin-card overflow-hidden rounded-2xl">
              <CardHead title="Everything listed" icon={Armchair} right={<span className="text-xs text-muted-2">{all.length} {all.length === 1 ? "entry" : "entries"}</span>} />
              {/* Property by property, room by room, under a heading row each, as on a phone. */}
              <Table head={["Item", "Next service", "Actions"]} min="36rem">
                {sorted.map((i, n) => (
                  <Fragment key={i.id}>
                    {(n === 0 || placeOf(sorted[n - 1]) !== placeOf(i)) && (
                      <tr>
                        <th colSpan={3} scope="colgroup" className="bg-ink/[0.025] py-1.5 pr-5 pl-5 text-left text-xs font-bold text-muted-2">{placeOf(i)}</th>
                      </tr>
                    )}
                    <ItemRow i={i} locked={locked} onEdit={() => setEditing(i)} onService={() => setServicing(i)} />
                  </Fragment>
                ))}
              </Table>
            </section>
          )}
        </div>
      )}

      {!wide && (
        <div>
        {due.length > 0 && (
          <section className="admin-card mb-4 rounded-2xl border-star/30">
            <CardHead title="Service due" icon={Wrench} tint="#b45309" right={<span className="text-xs text-muted-2">in the next two weeks</span>} />
            <ul className="divide-y divide-ink/[0.07] text-sm">
              {due.map((i) => <Row key={i.id} i={i} d={d} locked={locked} showPlace onEdit={() => setEditing(i)} onService={() => setServicing(i)} />)}
            </ul>
          </section>
        )}

        <div className="space-y-4">
          {shown.map((b) => {
            const items = all.filter((i) => i.buildingId === b.building.id);
            if (items.length === 0) return null;
            const groups = [{ id: null as string | null, title: "Whole property" }, ...b.units.map((u) => ({ id: u.unit.id as string | null, title: unitName(u.unit) }))];
            const known = new Set(b.units.map((u) => u.unit.id));
            return (
              <section key={b.building.id} className="admin-card rounded-2xl">
                <CardHead title={b.building.name} icon={Armchair} right={<span className="text-xs text-muted-2">{items.reduce((n, i) => n + i.count, 0)} things</span>} />
                {groups.map((g) => {
                  const mine = items.filter((i) => (g.id === null ? i.unitId === null || !known.has(i.unitId) : i.unitId === g.id));
                  return mine.length === 0 ? null : (
                    <div key={g.id ?? "all"}>
                      <h3 className="border-y border-ink/[0.07] bg-ink/[0.025] px-4 py-1.5 text-xs font-bold text-muted-2">{g.title}</h3>
                      <ul className="divide-y divide-ink/[0.07] text-sm">
                        {mine.map((i) => <Row key={i.id} i={i} d={d} locked={locked} onEdit={() => setEditing(i)} onService={() => setServicing(i)} />)}
                      </ul>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>
        </div>
      )}
      </div>

      {editing && <ItemDialog d={d} existing={editing === "new" ? null : editing} startBuilding={building} onClose={() => setEditing(null)} />}
      {servicing && <ServiceDialog i={servicing} onClose={() => setServicing(null)} />}
    </>
  );
}

function Row({ i, d, locked, showPlace = false, onEdit, onService }: { i: InventoryItem; d: Dashboard; locked: boolean; showPlace?: boolean; onEdit: () => void; onService: () => void }) {
  const { now } = useManage();
  const next = nextServiceAt(i);
  const b = d.buildings.find((x) => x.building.id === i.buildingId);
  const u = i.unitId ? b?.units.find((x) => x.unit.id === i.unitId) : null;
  const place = showPlace ? [b?.building.name ?? "Property removed", u ? unitName(u.unit) : "Whole property"].join(", ") : undefined;
  return (
    <li className="px-4 py-3">
      <span className="flex items-start justify-between gap-3">
        <ItemName i={i} place={place} />
        <span className="shrink-0"><DuePill i={i} now={now} /></span>
      </span>
      <span className="mt-1 block text-xs text-muted-2">
        {next === null ? "No service reminders" : [`Next service ${dateIN(next)}`, intervalOf(i).toLowerCase(), i.lastServiceAt ? `last ${dateIN(i.lastServiceAt)}` : null].filter(Boolean).join(" · ")}
      </span>
      <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <ItemActions i={i} locked={locked} onEdit={onEdit} onService={onService} />
      </span>
    </li>
  );
}

/** One entry as a table row. */
function ItemRow({ i, place, locked, onEdit, onService }: { i: InventoryItem; place?: string; locked: boolean; onEdit: () => void; onService: () => void }) {
  const { now } = useManage();
  const next = nextServiceAt(i);
  return (
    <tr>
      <td className={td("first")}><ItemName i={i} place={place} /></td>
      <td className={td()}>
        {next === null ? (
          <span className="text-muted-2">No reminders</span>
        ) : (
          <>
            <span className="flex flex-wrap items-center gap-2 whitespace-nowrap">
              {dateIN(next)}
              <DuePill i={i} now={now} />
            </span>
            <span className="block text-xs text-muted-2">{[intervalOf(i), i.lastServiceAt ? `last ${dateIN(i.lastServiceAt)}` : null].filter(Boolean).join(" · ")}</span>
          </>
        )}
      </td>
      <td className={td("last")}>
        <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
          <ItemActions i={i} locked={locked} onEdit={onEdit} onService={onService} />
        </span>
      </td>
    </tr>
  );
}

const MAX_ITEM_COUNT = 500;

/** Adds something kept at a property (or in one room of it), or changes it. The property is chosen once, when it is added. */
function ItemDialog({ d, existing, startBuilding, onClose }: { d: Dashboard; existing: InventoryItem | null; startBuilding: string; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, refuse } = useFormCheck();
  const [buildingId, setBuildingId] = useState(existing?.buildingId ?? (startBuilding || d.buildings[0].building.id));
  const [unitId, setUnitId] = useState(existing?.unitId ?? "");
  const [kind, setKind] = useState<ItemKind>(existing?.kind ?? "BED");
  const [name, setName] = useState(existing?.name ?? "");
  const [count, setCount] = useState(existing?.count ?? 1);
  const [every, setEvery] = useState(existing?.serviceEveryDays ?? 0);
  const [last, setLast] = useState(existing?.lastServiceAt ? toDateInput(existing.lastServiceAt) : "");
  const b: BuildingView | null = d.buildings.find((x) => x.building.id === buildingId) ?? null;
  const input = { unitId: b?.units.some((u) => u.unit.id === unitId) ? unitId : null, kind, name, count, serviceEveryDays: every, lastServiceAt: every > 0 && last ? fromDateInput(last) : null };
  const valid = b !== null && itemInputValid(input, now);
  // Nothing here has to be typed, so the one thing that can be wrong is said as soon as it is.
  const lastProblem = every > 0 && last > toDateInput(now) ? "That day hasn’t come yet." : undefined;
  const save = async () => {
    if (!b || !valid) return refuse();
    if (await run(() => tools.saveItem(b.building, input, existing ?? undefined), existing ? "Saved." : "Item added.")) onClose();
  };
  // With one property, or once it is added, there is nothing to pick: the property is named under the title.
  const pick = existing === null && d.buildings.length > 1;

  const roomField = (
    <Field label={b?.building.kind === "FLATS" ? "Flat or room" : "Room"}>
      <Select value={unitId} onChange={setUnitId} options={[["", "Whole property"], ...(b?.units ?? []).map((u) => [u.unit.id, unitName(u.unit)] as const)]} />
    </Field>
  );
  const noteField = (
    <Field label="Brand or note" optional>
      <input className={field} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Voltas 1.5 ton" />
    </Field>
  );

  return (
    <AppDialog open onClose={onClose} title={existing ? "Change the item" : "Add an item"} description={pick ? undefined : (b?.building.name ?? "Property removed")} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 sm:grid-cols-2">
          <Field label="What">
            <Select autoFocus value={kind} onChange={setKind} options={ITEM_KINDS.map((k) => [k, ITEM_LABEL[k]] as const)} />
          </Field>
          {/* Not a <Field>: a label around three controls would press − when its text is tapped. */}
          <div>
            <label htmlFor="item-count" className="mb-1 block text-xs font-bold text-ink">How many</label>
            <Stepper id="item-count" value={count} onChange={setCount} max={MAX_ITEM_COUNT} noun="item" />
          </div>
        </div>
        {pick ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Property">
                <Select value={buildingId} onChange={(id) => { setBuildingId(id); setUnitId(""); }} options={buildingOptions(d)} />
              </Field>
              {roomField}
            </div>
            {noteField}
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">{roomField}{noteField}</div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Service">
            <Select value={String(every)} onChange={(v) => setEvery(Number(v))} options={SERVICE_INTERVALS.map((n) => [String(n), INTERVAL_LABEL[n]] as const)} />
          </Field>
          {every > 0 ? (
            <Field label="Last serviced" optional hint={lastProblem ? undefined : "Left empty, the first service counts from today."}>
              <DatePicker className={field} value={last} max={toDateInput(now)} aria-invalid={!!lastProblem || undefined} onChange={setLast} />
              <Problem>{lastProblem}</Problem>
            </Field>
          ) : (
            <p className="text-xs text-muted-2 sm:self-end sm:pb-1">Choose how often, and the item shows up here when its service is due.</p>
          )}
        </div>
        <DialogActions onClose={onClose} busy={busy}>{existing ? "Save changes" : "Add item"}</DialogActions>
      </form>
    </AppDialog>
  );
}

/** Records that an item was serviced today, with what it cost if anything. */
function ServiceDialog({ i, onClose }: { i: InventoryItem; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, refuse } = useFormCheck();
  const [cost, setCost] = useState<number | null>(null);
  const problem = (cost ?? 0) > MAX_EXPENSE_AMOUNT ? `The cost can be at most ${rupees(MAX_EXPENSE_AMOUNT)}.` : undefined;
  const save = async () => {
    if (problem) return refuse();
    if (await run(() => tools.markServiced(i, cost ?? 0, itemTitle(i)), "Marked as serviced today.")) onClose();
  };
  return (
    <AppDialog open onClose={onClose} title="Serviced today" description={`${itemTitle(i)}. The next service will be due on ${dateIN(now + i.serviceEveryDays * DAY_MS)}.`}>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="What it cost" optional hint={problem ? undefined : "A cost is added to Expenses as Maintenance."}>
          <RupeeField value={cost} onChange={setCost} placeholder="e.g. 600" autoFocus invalid={!!problem} />
          <Problem>{problem}</Problem>
        </Field>
        <DialogActions onClose={onClose} busy={busy}>Mark serviced</DialogActions>
      </form>
    </AppDialog>
  );
}
