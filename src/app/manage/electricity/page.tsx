"use client";

import { Camera, Zap } from "lucide-react";
import { useRef, useState } from "react";
import { CardHead, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { uploadWorkerFile, useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote, MonthStepper, useLiveRetry } from "@/components/manage/premium-ui";
import { Problem, Table, Toolbar, rupees, td, TableOrCards } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { type Building, monthKey, monthLabel, nextMonth, previousMonth, unitName } from "@/lib/manage/models";
import { MAX_METER_READING, type MeterReading, meterCost, meterCostOf, meterId, meterLocked, meterProblem, meterUnits, parseRate, rateLabel, splitCost, tenantsDuring } from "@/lib/manage/premium";
import type { Dashboard, UnitView } from "@/lib/manage/views";

export default function Electricity() {
  return (
    <PremiumScreen title="Electricity" description="Read each room’s meter once a month; the bill is split between its tenants and added to their rent.">
      {(d, locked) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            Meter readings belong to a property’s rooms.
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
  const live = useLiveRetry<MeterReading[]>((onData, onError) => tools.observeMeterReadings(scope, onData, onError), `meters:${scopeKey}`);
  const thisMonth = monthKey(now);
  const [buildingId, setBuildingId] = useState(d.buildings[0].building.id);
  const [month, setMonth] = useState(thisMonth);
  const [entering, setEntering] = useState<string | null>(null);
  const b = d.buildings.find((x) => x.building.id === buildingId) ?? d.buildings[0];
  const byId = new Map((live.data ?? []).map((r) => [r.id, r]));
  const at = (unitId: string, m: string) => byId.get(meterId(unitId, m)) ?? null;
  const rows = b.units.map((u) => ({ u, r: at(u.unit.id, month), tenants: tenantsDuring(d.tenancies, u.unit.id, month) }));
  const total = rows.reduce((sum, x) => sum + (x.r ? meterCost(x.r) : 0), 0);
  const read = rows.filter((x) => x.r !== null).length;
  const open = entering ? (b.units.find((u) => u.unit.id === entering) ?? null) : null;

  return (
    <>
      <Toolbar>
        <MonthStepper className="max-sm:w-full" month={month} onChange={setMonth} max={thisMonth} />
        <span className="w-full empty:hidden sm:w-auto"><BuildingSelect d={d} value={b.building.id} onChange={setBuildingId} all={false} /></span>
      </Toolbar>
      <LiveNote live={live} what="the meter readings" />

      {/* The price and how far this month's readings have got, side by side where there is room. */}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <RateCard building={b.building} locked={locked} />
        {rows.length > 0 && (
          <section className="admin-card rounded-2xl p-4">
            <span className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-bold text-ink">Meters read for {monthLabel(month)}</span>
              <span className="text-xs text-muted-2 tabular-nums">{rupees(total)} billed</span>
            </span>
            <span className="mt-1 block text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">
              {read} <span className="text-base font-semibold tracking-normal text-muted-2">of {rows.length} {rows.length === 1 ? "room" : "rooms"}</span>
            </span>
            <span className="mt-2 block h-2 overflow-hidden rounded-full bg-ink/[0.08]" role="progressbar" aria-label="Meters read" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={read}>
              <span className="block h-full rounded-full bg-ok" style={{ width: `${(read / rows.length) * 100}%` }} />
            </span>
            <span className="mt-2 block text-xs text-muted-2">
              {read === rows.length ? "Every room is read for this month." : `${rows.length - read} still to read. Each bill is split between the room’s tenants and added to their rent.`}
            </span>
          </section>
        )}
      </div>

      <section className="admin-card rounded-2xl">
        <CardHead title={`Meters, ${monthLabel(month)}`} icon={Zap} right={b.units.length === 0 ? <span className="text-xs text-muted-2">{rupees(total)} billed</span> : undefined} />
        {b.units.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">This property has no rooms yet.</p>
        ) : (
          <div className="@container">
            <TableOrCards
              min={40}
              table={() => (
                <div>
                  <Table head={["Room", "Meter", "Bill", "Split between", "Actions"]} min="40rem">
                    {rows.map(({ u, r, tenants }) => (
                      <tr key={u.unit.id}>
                        <td className={`${td("first")} font-semibold whitespace-nowrap`}>{unitName(u.unit)}</td>
                        <td className={`${td()} whitespace-nowrap`}><Meter r={r} last={at(u.unit.id, previousMonth(month))} /></td>
                        <td className={`${td()} font-semibold whitespace-nowrap tabular-nums`}>{r ? rupees(meterCost(r)) : <span className="font-normal text-muted-2">–</span>}</td>
                        <td className={td()}><Split r={r} tenants={tenants} /></td>
                        <td className={`${td("last")} text-right`}><Action r={r} locked={locked} after={at(u.unit.id, nextMonth(month)) !== null} onClick={() => setEntering(u.unit.id)} /></td>
                      </tr>
                    ))}
                  </Table>
                </div>
              )}
              cards={() => (
                <ul className="divide-y divide-ink/[0.07]">
                  {rows.map(({ u, r, tenants }) => (
                    <li key={u.unit.id} className="px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block font-semibold">{unitName(u.unit)}</span>
                          <Split r={r} tenants={tenants} />
                        </span>
                        <span className="shrink-0 text-right">
                          {r ? <span className="block font-semibold tabular-nums">{rupees(meterCost(r))}</span> : <span className="block text-xs font-semibold text-muted-2">Not read yet</span>}
                        </span>
                      </div>
                      {/* The meter and what to do with it share the last line. */}
                      <div className="mt-1.5 flex items-center justify-between gap-3">
                        <span className="min-w-0 text-xs"><Meter r={r} last={at(u.unit.id, previousMonth(month))} inline /></span>
                        <span className="shrink-0"><Action r={r} locked={locked} after={at(u.unit.id, nextMonth(month)) !== null} onClick={() => setEntering(u.unit.id)} /></span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            />
          </div>
        )}
      </section>

      {open && (
        <ReadingDialog
          key={`${open.unit.id}:${month}`}
          building={b.building}
          u={open}
          month={month}
          existing={at(open.unit.id, month)}
          before={at(open.unit.id, previousMonth(month))}
          after={at(open.unit.id, nextMonth(month))}
          d={d}
          onClose={() => setEntering(null)}
        />
      )}
    </>
  );
}

/** Last month's reading to this month's, and the units between; or what the meter last showed. */
function Meter({ r, last, inline = false }: { r: MeterReading | null; last: MeterReading | null; inline?: boolean }) {
  if (r) {
    return (
      <span className={inline ? "text-muted-2 tabular-nums" : "tabular-nums"}>
        {r.previous} → {r.reading}
        <span className={inline ? "" : "block text-xs text-muted-2"}>{inline ? " · " : ""}{meterUnits(r)} units at {rateLabel(r.rate)}</span>
      </span>
    );
  }
  return <span className="text-xs text-muted-2 tabular-nums">{last ? `Last reading ${last.reading}` : "No earlier reading"}</span>;
}

function Split({ r, tenants }: { r: MeterReading | null; tenants: { id: string; name: string }[] }) {
  if (r) {
    const shares = Object.entries(r.shares);
    if (shares.length === 0) return <span className="text-xs text-muted-2">Nobody lived here: not charged</span>;
    return (
      <span className="block text-xs text-muted-2">
        {shares.map(([id, share]) => `${tenants.find((t) => t.id === id)?.name ?? "A tenant"} ${rupees(share)}`).join(" · ")}
      </span>
    );
  }
  return <span className="text-xs text-muted-2">{tenants.length === 0 ? "Empty this month" : tenants.map((t) => t.name).join(", ")}</span>;
}

function Action({ r, locked, after, onClick }: { r: MeterReading | null; locked: boolean; after: boolean; onClick: () => void }) {
  const { now } = useManage();
  if (r && (meterLocked(r, now) || after)) return <Pill>Locked</Pill>;
  return <Button size="xs" variant={r ? "neutral" : "soft"} disabled={locked} onClick={onClick}>{r ? "Correct" : "Enter reading"}</Button>;
}

function RateCard({ building, locked }: { building: Building; locked: boolean }) {
  const { tools, owns } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (building.electricityRate > 0 ? String(building.electricityRate / 100) : "");
  const paise = parseRate(shown);
  const changed = paise !== null && paise !== building.electricityRate;
  // The price is the owner's to set; a caretaker enters readings at it.
  if (!owns(building)) {
    return (
      <section className="admin-card rounded-2xl p-4 text-sm">
        <span className="block font-bold">Price of one unit at {building.name}</span>
        <span className="block text-muted-2">
          {building.electricityRate > 0 ? `${rateLabel(building.electricityRate)} a unit, set by the owner.` : `Not set yet. Ask ${building.ownerName || "the owner"} to set it before you enter readings.`}
        </span>
      </section>
    );
  }
  const typed = shown.trim() !== "";
  // A price that can't be right is said as it is typed; an empty box, once they try to save.
  const problem = typed && paise === null ? "Enter a price up to ₹100, like 8.50." : checked && !typed ? "Enter the price of one unit." : undefined;
  const unset = building.electricityRate <= 0;
  return (
    <section className="admin-card rounded-2xl p-4">
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (paise === null) return refuse();
          if (changed) void run(() => tools.setElectricityRate(building, shown), "Price per unit saved.").then((ok) => ok && setText(null));
        }}
      >
        <label htmlFor="unit-price" className="mb-1 block text-xs font-bold text-ink">Price of one unit at {building.name}</label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative block w-32">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-bold text-brand" aria-hidden>₹</span>
            <input
              id="unit-price"
              className={`${field} pl-7 font-semibold tabular-nums`}
              inputMode="decimal"
              autoComplete="off"
              value={shown}
              disabled={locked}
              placeholder="8.50"
              onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))}
              aria-invalid={!!problem || undefined}
              aria-describedby="unit-price-note"
            />
          </span>
          <span className="text-sm text-muted-2">a unit</span>
          {/* Off only when the box already shows the saved price: then there is nothing to save. */}
          <Button type="submit" size="sm" variant={unset ? "primary" : "neutral"} loading={busy} disabled={locked || (paise !== null && !changed)}>Save price</Button>
        </div>
        <span id="unit-price-note" className="block">
          {problem ? (
            <Problem>{problem}</Problem>
          ) : (
            <span className="mt-1 block text-xs text-muted-2">
              {unset ? "Set this first: a bill is the units used × this price." : paise !== building.electricityRate ? `Now ${rateLabel(building.electricityRate)} a unit. A new price applies to readings saved after it.` : "Readings you save are billed at this price."}
            </span>
          )}
        </span>
      </form>
    </section>
  );
}

/** Enters (or, for 24 hours, corrects) one room's meter reading for a month, and shows the bill it makes. */
function ReadingDialog({ building, u, month, existing, before, after, d, onClose }: { building: Building; u: UnitView; month: string; existing: MeterReading | null; before: MeterReading | null; after: MeterReading | null; d: Dashboard; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const file = useRef<HTMLInputElement>(null);
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, String(MAX_METER_READING).length);
  const [previous, setPrevious] = useState(String(before?.reading ?? existing?.previous ?? ""));
  const [reading, setReading] = useState(existing ? String(existing.reading) : "");
  const [photo, setPhoto] = useState<File | null>(null);
  const p = previous === "" ? null : Number(previous);
  const r = reading === "" ? null : Number(reading);
  const problem = p === null || r === null ? "invalid" : meterProblem({ rate: building.electricityRate, month, previous: p, reading: r, existing, before, after }, now);
  const tenants = tenantsDuring(d.tenancies, u.unit.id, month);
  const cost = p !== null && r !== null && r >= p ? meterCostOf(r - p, building.electricityRate) : null;
  const shares = cost === null ? {} : splitCost(cost, tenants.map((t) => t.id));
  // A reading below the previous one is said as it is typed; an empty box, once they try to save.
  const errors = {
    previous: checked && p === null ? "Enter the meter at the start of the month." : undefined,
    reading: p !== null && r !== null && r < p ? `This can’t be lower than the previous reading (${p}).` : checked && r === null ? "Enter the meter reading." : undefined,
  };

  const save = async () => {
    if (p === null || r === null || problem) return refuse();
    const ok = await run(async () => {
      const url = photo ? (await uploadWorkerFile("meters", photo)).url : undefined;
      await tools.saveMeterReading(building, u.unit.id, month, { previous: p, reading: r, tenancies: d.tenancies, existing, before, after, photo: url });
    }, existing ? "Reading corrected." : "Reading saved. Each share is added to the rent due.");
    if (ok) onClose();
  };

  if (building.electricityRate <= 0) {
    return (
      <AppDialog open onClose={onClose} title={`${unitName(u.unit)}, ${monthLabel(month)}`}>
        <div className="mt-5 grid gap-4">
          <p className="text-sm text-muted-2">Set the price of one unit for {building.name} first: a bill is the units used × that price.</p>
          <div className="flex justify-end border-t border-ink/[0.07] pt-4">
            <Button size="sm" className="max-sm:flex-1" onClick={onClose}>OK</Button>
          </div>
        </div>
      </AppDialog>
    );
  }
  return (
    <AppDialog open onClose={onClose} title={`${unitName(u.unit)}, ${monthLabel(month)}`} description={`The meter at the end of the month, at ${rateLabel(building.electricityRate)} a unit.`} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="grid grid-cols-2 gap-4">
          <Field label="Previous reading" hint={errors.previous ? undefined : before ? "Carried on from last month." : "The meter at the start of the month."}>
            <input className={`${field} tabular-nums disabled:cursor-not-allowed disabled:opacity-60`} inputMode="numeric" autoComplete="off" value={previous} disabled={before !== null} onChange={(e) => setPrevious(digits(e.target.value))} aria-invalid={!!errors.previous || undefined} />
            <Problem>{errors.previous}</Problem>
          </Field>
          <Field label="Reading now">
            <input className={`${field} font-semibold tabular-nums`} inputMode="numeric" autoComplete="off" autoFocus value={reading} onChange={(e) => setReading(digits(e.target.value))} aria-invalid={!!errors.reading || undefined} />
            <Problem>{errors.reading}</Problem>
          </Field>
        </div>

        {/* The bill this reading makes: the same three figures whether or not they can be worked out yet. */}
        <div className="rounded-xl border border-ink/[0.08] bg-white/60 px-3 py-2.5 text-sm" aria-live="polite">
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className="text-xs text-muted-2">Units used</dt>
              <dd className="font-semibold tabular-nums">{cost === null ? "–" : r! - p!}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-2">Price a unit</dt>
              <dd className="font-semibold tabular-nums">{rateLabel(building.electricityRate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-2">Bill</dt>
              <dd className="font-bold tabular-nums text-brand-dark">{cost === null ? "–" : rupees(cost)}</dd>
            </div>
          </dl>
          <p className="mt-2 border-t border-ink/[0.07] pt-2 text-xs text-muted-2">
            {tenants.length === 0
              ? "Nobody lived in this room that month, so nobody is charged."
              : cost === null
                ? `Split equally between ${tenants.map((t) => t.name).join(", ")}.`
                : `Split equally: ${tenants.map((t) => `${t.name} ${rupees(shares[t.id] ?? 0)}`).join(" · ")}`}
          </p>
        </div>

        <div>
          <span className="mb-1 block text-xs font-bold text-ink">Meter photo<span className="font-medium text-muted-2"> (optional)</span></span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Button size="sm" variant="neutral" onClick={() => file.current?.click()}><Camera aria-hidden /> {photo ? "Change photo" : existing?.photo ? "Replace photo" : "Add a photo"}</Button>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-2">{photo?.name ?? (existing?.photo ? "A photo is saved with this reading." : "Proof of the reading, if a tenant asks.")}</span>
            {photo && <Button size="xs" variant="ghost" onClick={() => { setPhoto(null); if (file.current) file.current.value = ""; }}>Remove</Button>}
            {existing?.photo && !photo && <a href={existing.photo} target="_blank" rel="noreferrer" className="text-xs font-bold">See it</a>}
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </div>
        </div>

        {problem === "locked" ? (
          <p role="alert" className="text-sm font-semibold text-brand-dark">This reading is locked: it can be corrected for 24 hours, and not once next month’s reading is saved.</p>
        ) : (
          <p className="text-xs text-muted-2">{existing ? "A reading can be corrected for 24 hours after it was first saved." : "After saving, you have 24 hours to correct it."}</p>
        )}
        <DialogActions onClose={onClose} busy={busy}>{existing ? "Save correction" : "Save reading"}</DialogActions>
      </form>
    </AppDialog>
  );
}
