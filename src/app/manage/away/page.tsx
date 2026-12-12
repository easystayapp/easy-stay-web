"use client";

import { ChevronLeft, ChevronRight, Plane, Utensils } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, EmptyState, field } from "@/components/admin/ui";
import { useLive, useManage } from "@/components/manage/manage-context";
import { Screen, Table, Toolbar, buildingOptions, dateIN, td } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { type AwayPeriod, type MealSkip, dayKey, dayKeyOf, dayStart, placeDay } from "@/lib/manage/community";
import { DAY_MS } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";

const MEAL_LABEL: Record<string, string> = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Snacks", DINNER: "Dinner" };
const arrow = "flex size-9 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";
/** How far the cook can look: a week back, two weeks ahead. */
const BACK = 7;
const AHEAD = 14;
/** A day key (20261212) as the yyyy-mm-dd a date input uses, and back. */
const toInput = (key: number) => `${Math.trunc(key / 10000)}-${String(Math.trunc(key / 100) % 100).padStart(2, "0")}-${String(key % 100).padStart(2, "0")}`;
const fromInput = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? Number(v.replaceAll("-", "")) : null);

export default function Away() {
  return (
    <Screen title="Away & meals" description="Who is away, and how many plates to cook for.">
      {(d) =>
        d.buildings.length === 0 ? (
          <EmptyState title="Add a property first">
            Tenants on the EasyStay app mark the days they are away and the meals they skip.
            <span className="mt-5 flex justify-center"><ButtonLink href="/manage/properties" size="sm">Go to properties</ButtonLink></span>
          </EmptyState>
        ) : (
          <Day d={d} />
        )
      }
    </Screen>
  );
}

function Day({ d }: { d: Dashboard }) {
  const { tools, now } = useManage();
  const today = dayKeyOf(now);
  const [buildingId, setBuildingId] = useState(d.buildings[0].building.id);
  const [day, setDay] = useState(today);
  const building = (d.buildings.find((b) => b.building.id === buildingId) ?? d.buildings[0]).building;
  const away = useLive<AwayPeriod[]>((onData, onError) => tools.observeAway(building.id, onData, onError), `away:${building.id}`);
  const skips = useLive<MealSkip[]>((onData, onError) => tools.observeMealSkips(building.id, day, onData, onError), `skips:${building.id}:${day}`);
  const move = (by: number) => setDay(dayKey(new Date(dayStart(day).getTime() + by * DAY_MS + DAY_MS / 2)));
  const first = dayKeyOf(dayStart(today).getTime() - BACK * DAY_MS + DAY_MS / 2);
  const last = dayKeyOf(dayStart(today).getTime() + AHEAD * DAY_MS + DAY_MS / 2);
  const p = placeDay(building, d.tenancies, away.data ?? [], skips.data ?? [], day);
  const label = day === today ? "Today" : dayStart(day).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const loading = away.data === null || skips.data === null;
  const error = away.error ?? skips.error;
  const upcoming = (away.data ?? []).filter((a) => a.from > day).sort((a, b) => a.from - b.from);
  const nameOf = (a: AwayPeriod) => d.tenancies.find((t) => t.id === a.tenancyId && t.linkedUid === a.tenantUid)?.name ?? null;

  return (
    <>
      <Toolbar>
        <div className="flex flex-wrap items-center gap-2">
          <div className="admin-card flex items-center gap-1 rounded-full p-1">
            <button type="button" className={arrow} disabled={day <= first} onClick={() => move(-1)}>
              <ChevronLeft className="size-4" aria-hidden />
              <span className="sr-only">Previous day</span>
            </button>
            <span className="min-w-32 text-center text-sm font-bold" aria-live="polite">{label}</span>
            <button type="button" className={arrow} disabled={day >= last} onClick={() => move(1)}>
              <ChevronRight className="size-4" aria-hidden />
              <span className="sr-only">Next day</span>
            </button>
          </div>
          {day !== today && <Button size="sm" variant="ghost" onClick={() => setDay(today)}>Back to today</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {/* Straight to a day, within the same week back and two weeks ahead the arrows reach. A day outside that is ignored. */}
          <input
            type="date"
            aria-label="Day"
            className={`${field} max-sm:flex-1 sm:w-44`}
            value={toInput(day)}
            min={toInput(first)}
            max={toInput(last)}
            onChange={(e) => {
              const key = fromInput(e.target.value);
              if (key !== null && key >= first && key <= last) setDay(key);
            }}
          />
          {d.buildings.length > 1 && (
            <Select aria-label="Property" className="max-sm:flex-1 sm:w-52" value={building.id} onChange={setBuildingId} options={buildingOptions(d)} />
          )}
        </div>
      </Toolbar>

      {error && <p role="alert" className="mb-4 text-sm font-semibold text-brand-dark">Couldn’t load this day: {error}</p>}

      <div className="@container"><div className="grid items-start gap-4 @[52rem]:grid-cols-2">
        <section className="admin-card overflow-hidden rounded-2xl">
          <CardHead title="Meals" icon={Utensils} right={<span className="text-xs text-muted-2">{p.living} living here</span>} />
          {!building.food ? (
            <p className="p-4 text-sm text-muted-2">{building.name} doesn’t serve food. Switch food on in the property’s details to count plates here.</p>
          ) : loading ? (
            <p className="p-4 text-sm text-muted-2">Loading…</p>
          ) : (
            <Table head={["Meal", "Plates", "Not eating"]} min="0">
              {p.meals.map((m) => (
                <tr key={m.meal}>
                  <td className={`${td("first")} font-bold`}>{MEAL_LABEL[m.meal] ?? m.meal}</td>
                  <td className={`${td()} text-lg leading-5 font-bold tabular-nums`}>{Math.max(0, m.eating)}</td>
                  <td className={`${td("last")} text-xs text-muted-2`}>
                    {m.skipping.length === 0 && m.away.length === 0 ? (
                      "Everyone eats"
                    ) : (
                      <>
                        {m.skipping.length > 0 && <span className="block"><span className="font-semibold text-ink">Skipping:</span> {m.skipping.join(", ")}</span>}
                        {m.away.length > 0 && <span className="block"><span className="font-semibold text-ink">Away:</span> {m.away.join(", ")}</span>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">Tenants who aren’t on the EasyStay app can’t say, so they count as eating.</p>
        </section>

        <div className="space-y-4">
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead title={`Away ${day === today ? "today" : "that day"}`} icon={Plane} right={<span className="text-xs text-muted-2">{p.away.length}</span>} />
            {loading ? (
              <p className="p-4 text-sm text-muted-2">Loading…</p>
            ) : p.away.length === 0 ? (
              <p className="p-4 text-sm text-muted-2">Nobody has said they are away.</p>
            ) : (
              <AwayTable rows={p.away.map(({ name, period }) => ({ name, period }))} />
            )}
          </section>

          {upcoming.some((a) => nameOf(a)) && (
            <section className="admin-card overflow-hidden rounded-2xl">
              <CardHead title="Going away later" icon={Plane} />
              <AwayTable rows={upcoming.flatMap((a) => { const name = nameOf(a); return name ? [{ name, period: a }] : []; })} />
            </section>
          )}
        </div>
      </div></div>
    </>
  );
}

const AwayTable = ({ rows }: { rows: { name: string; period: AwayPeriod }[] }) => (
  <Table head={["Tenant", "From", "To", "Note"]} min="0">
    {rows.map(({ name, period }) => (
      <tr key={period.id}>
        <td className={`${td("first")} font-bold`}>{name}</td>
        <td className={`${td()} whitespace-nowrap`}>{dateIN(dayStart(period.from).getTime())}</td>
        <td className={`${td()} whitespace-nowrap`}>{dateIN(dayStart(period.to).getTime())}</td>
        <td className={`${td("last")} text-xs text-muted-2`}>{period.note || "No note"}</td>
      </tr>
    ))}
  </Table>
);
