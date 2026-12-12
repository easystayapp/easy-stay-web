"use client";

import { Camera, Zap } from "lucide-react";
import { useRef, useState } from "react";
import { CardHead, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { uploadWorkerFile, useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { PremiumScreen } from "@/components/manage/plan-gate";
import { BuildingSelect, LiveNote, MonthStepper } from "@/components/manage/premium-ui";
import { Table, Toolbar, rupees, td } from "@/components/manage/ui";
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
  const live = useLive<MeterReading[]>((onData, onError) => tools.observeMeterReadings(scope, onData, onError), `meters:${scopeKey}`);
  const thisMonth = monthKey(now);
  const [buildingId, setBuildingId] = useState(d.buildings[0].building.id);
  const [month, setMonth] = useState(thisMonth);
  const [entering, setEntering] = useState<string | null>(null);
  const b = d.buildings.find((x) => x.building.id === buildingId) ?? d.buildings[0];
  const byId = new Map((live.data ?? []).map((r) => [r.id, r]));
  const at = (unitId: string, m: string) => byId.get(meterId(unitId, m)) ?? null;
  const rows = b.units.map((u) => ({ u, r: at(u.unit.id, month), tenants: tenantsDuring(d.tenancies, u.unit.id, month) }));
  const total = rows.reduce((sum, x) => sum + (x.r ? meterCost(x.r) : 0), 0);
  const open = entering ? (b.units.find((u) => u.unit.id === entering) ?? null) : null;

  return (
    <>
      <Toolbar>
        <MonthStepper month={month} onChange={setMonth} max={thisMonth} />
        <BuildingSelect d={d} value={b.building.id} onChange={setBuildingId} all={false} />
      </Toolbar>
      <LiveNote live={live} what="the meter readings" />

      <RateCard building={b.building} locked={locked} />

      <section className="admin-card rounded-2xl">
        <CardHead title={`Meters, ${monthLabel(month)}`} icon={Zap} right={<span className="text-xs text-muted-2">{rupees(total)} billed</span>} />
        {b.units.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">This property has no rooms yet.</p>
        ) : (
          <>
            <div className="hidden md:block">
              <Table head={["Room", "Previous", "Reading", "Units", "Bill", "Split between", ""]} min="52rem">
                {rows.map(({ u, r, tenants }) => (
                  <tr key={u.unit.id}>
                    <td className={`${td("first")} font-semibold whitespace-nowrap`}>{unitName(u.unit)}</td>
                    <td className={`${td()} tabular-nums`}>{r ? r.previous : (at(u.unit.id, previousMonth(month))?.reading ?? "–")}</td>
                    <td className={`${td()} tabular-nums`}>{r ? r.reading : "–"}</td>
                    <td className={`${td()} tabular-nums`}>{r ? meterUnits(r) : "–"}</td>
                    <td className={`${td()} font-semibold whitespace-nowrap tabular-nums`}>{r ? rupees(meterCost(r)) : "–"}</td>
                    <td className={td()}><Split r={r} tenants={tenants} /></td>
                    <td className={`${td("last")} text-right`}><Action r={r} locked={locked} after={at(u.unit.id, nextMonth(month)) !== null} onClick={() => setEntering(u.unit.id)} /></td>
                  </tr>
                ))}
              </Table>
            </div>
            <ul className="divide-y divide-ink/[0.07] md:hidden">
              {rows.map(({ u, r, tenants }) => (
                <li key={u.unit.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-semibold">{unitName(u.unit)}</span>
                    <span className="font-semibold tabular-nums">{r ? rupees(meterCost(r)) : "No reading"}</span>
                  </div>
                  {r && <p className="text-xs text-muted-2 tabular-nums">{r.previous} to {r.reading} · {meterUnits(r)} units at {rateLabel(r.rate)}</p>}
                  <Split r={r} tenants={tenants} />
                  <div className="flex justify-end"><Action r={r} locked={locked} after={at(u.unit.id, nextMonth(month)) !== null} onClick={() => setEntering(u.unit.id)} /></div>
                </li>
              ))}
            </ul>
          </>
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
  return <Button size="sm" variant={r ? "ghost" : "neutral"} disabled={locked} onClick={onClick}>{r ? "Correct" : "Enter reading"}</Button>;
}

function RateCard({ building, locked }: { building: Building; locked: boolean }) {
  const { tools, owns } = useManage();
  const { busy, run } = useManageAction();
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (building.electricityRate > 0 ? String(building.electricityRate / 100) : "");
  const paise = parseRate(shown);
  const changed = paise !== null && paise !== building.electricityRate;
  // The price is the owner's to set; a caretaker enters readings at it.
  if (!owns(building)) {
    return (
      <section className="admin-card mb-4 rounded-2xl p-4 text-sm">
        <span className="block font-bold">Price of one unit at {building.name}</span>
        <span className="block text-muted-2">
          {building.electricityRate > 0 ? `${rateLabel(building.electricityRate)} a unit, set by the owner.` : `Not set yet. Ask ${building.ownerName || "the owner"} to set it before you enter readings.`}
        </span>
      </section>
    );
  }
  return (
    <section className="admin-card mb-4 rounded-2xl p-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) void run(() => tools.setElectricityRate(building, shown), "Price per unit saved.").then((ok) => ok && setText(null));
        }}
      >
        <Field label={`Price of one unit at ${building.name}`} hint={building.electricityRate > 0 ? `Now ${rateLabel(building.electricityRate)} a unit. A new price applies to readings saved after it.` : "Set this first: bills are units used × this price."} className="min-w-56">
          <span className="flex items-center gap-2">
            <span className="text-sm font-bold text-muted-2">₹</span>
            <input className={`${field} max-w-32 tabular-nums`} inputMode="decimal" value={shown} disabled={locked} placeholder="8.50" onChange={(e) => setText(e.target.value.replace(/[^\d.,]/g, "").slice(0, 6))} />
          </span>
        </Field>
        <Button type="submit" size="sm" variant="neutral" loading={busy} disabled={locked || !changed}>Save price</Button>
      </form>
    </section>
  );
}

function ReadingDialog({ building, u, month, existing, before, after, d, onClose }: { building: Building; u: UnitView; month: string; existing: MeterReading | null; before: MeterReading | null; after: MeterReading | null; d: Dashboard; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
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

  const save = async () => {
    if (p === null || r === null || problem) return;
    const ok = await run(async () => {
      const url = photo ? (await uploadWorkerFile("meters", photo)).url : undefined;
      await tools.saveMeterReading(building, u.unit.id, month, { previous: p, reading: r, tenancies: d.tenancies, existing, before, after, photo: url });
    }, existing ? "Reading corrected." : "Reading saved. Each share is added to the rent due.");
    if (ok) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title={`${unitName(u.unit)}, ${monthLabel(month)}`} description={`The meter at the end of the month, at ${rateLabel(building.electricityRate)} a unit.`} wide>
      {building.electricityRate <= 0 ? (
        <p className="mt-5 text-sm text-muted-2">Set the price of one unit for {building.name} first.</p>
      ) : (
        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="Previous reading" hint={before ? "Carried on from last month’s reading." : "The meter at the start of the month."}>
            <input className={`${field} tabular-nums`} inputMode="numeric" value={previous} disabled={before !== null} onChange={(e) => setPrevious(digits(e.target.value))} />
          </Field>
          <Field label="Reading now">
            <input className={`${field} tabular-nums`} inputMode="numeric" autoFocus value={reading} onChange={(e) => setReading(digits(e.target.value))} />
          </Field>
          <div className="admin-well rounded-xl p-3 text-sm sm:col-span-2">
            {cost === null ? (
              <p className="text-muted-2">{r !== null && p !== null && r < p ? "The reading can’t be lower than the previous one." : "Enter both readings to see the bill."}</p>
            ) : (
              <>
                <p><strong className="tabular-nums">{r! - p!}</strong> units · bill <strong className="tabular-nums">{rupees(cost)}</strong></p>
                <p className="mt-1 text-xs text-muted-2">
                  {tenants.length === 0 ? "Nobody lived in this room that month, so nobody is charged." : `Split equally: ${tenants.map((t) => `${t.name} ${rupees(shares[t.id] ?? 0)}`).join(" · ")}`}
                </p>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
            <Button size="sm" variant="neutral" onClick={() => file.current?.click()}><Camera aria-hidden /> {photo ? "Change photo" : "Add a meter photo"}</Button>
            <span className="min-w-0 truncate text-xs text-muted-2">{photo?.name ?? (existing?.photo ? "A photo is saved with this reading." : "Optional: proof of the reading.")}</span>
            {existing?.photo && !photo && <a href={existing.photo} target="_blank" rel="noreferrer" className="text-xs font-bold">See it</a>}
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </div>
          {problem === "locked" && <p className="text-sm font-semibold text-brand-dark sm:col-span-2">This reading is locked: it can be corrected for 24 hours, and not once next month’s reading is saved.</p>}
          <p className="text-xs text-muted-2 sm:col-span-2">You can correct a reading for 24 hours after saving it.</p>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm" loading={busy} disabled={problem !== null}>{existing ? "Save correction" : "Save reading"}</Button>
          </div>
        </form>
      )}
    </AppDialog>
  );
}
