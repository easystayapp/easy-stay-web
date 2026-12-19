"use client";

import { ChevronLeft, ChevronRight, Plane, Utensils } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, EmptyState, field } from "@/components/admin/ui";
import { useLive, useManage } from "@/components/manage/manage-context";
import { Screen, Toolbar, buildingOptions, dateIN } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { type AwayPeriod, type MealSkip, dayKey, dayKeyOf, dayStart, placeDay } from "@/lib/manage/community";
import { DAY_MS } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";
import { DatePicker } from "@/components/ui/date-picker";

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
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <div className="admin-card flex items-center gap-1 rounded-full p-1 max-sm:flex-1">
            <button type="button" className={arrow} disabled={day <= first} onClick={() => move(-1)}>
              <ChevronLeft className="size-4" aria-hidden />
              <span className="sr-only">Previous day</span>
            </button>
            <span className="min-w-32 flex-1 text-center text-sm font-bold" aria-live="polite">{label}</span>
            <button type="button" className={arrow} disabled={day >= last} onClick={() => move(1)}>
              <ChevronRight className="size-4" aria-hidden />
              <span className="sr-only">Next day</span>
            </button>
          </div>
          {day !== today && <Button size="sm" variant="ghost" onClick={() => setDay(today)}>Back to today</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {/* Straight to a day, within the same week back and two weeks ahead the arrows reach. A day outside that is ignored. */}
          <DatePicker
            aria-label="Day"
            required
            className={`${field} max-sm:flex-1 sm:w-52`}
            value={toInput(day)}
            min={toInput(first)}
            max={toInput(last)}
            onChange={(v) => {
              const key = fromInput(v);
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
            <ul className="grid grid-cols-2 gap-px bg-ink/[0.07]">
              {p.meals.map((m) => {
                const plates = Math.max(0, m.eating);
                return (
                  <li key={m.meal} className="bg-white/80 p-4">
                    <span className="block text-xs font-bold text-muted-2">{MEAL_LABEL[m.meal] ?? m.meal}</span>
                    <span className="mt-0.5 block">
                      <span className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">{plates}</span>
                      <span className="ml-1.5 text-sm text-muted-2">{plates === 1 ? "plate" : "plates"} of {p.living}</span>
                    </span>
                    <span className="mt-1.5 block space-y-0.5 text-xs text-muted-2">
                      {m.skipping.length === 0 && m.away.length === 0 ? (
                        <span className="block">Everyone eats</span>
                      ) : (
                        <>
                          {m.skipping.length > 0 && <span className="block"><span className="font-semibold text-ink">Skipping:</span> {m.skipping.join(", ")}</span>}
                          {m.away.length > 0 && <span className="block"><span className="font-semibold text-ink">Away:</span> {m.away.join(", ")}</span>}
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">Tenants who aren’t on the EasyStay app can’t say, so they count as eating.</p>
        </section>

        <div className="space-y-4">
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead title={`Away ${day === today ? "today" : "that day"}`} icon={Plane} right={p.away.length > 0 ? <span className="text-xs text-muted-2">{p.away.length === 1 ? "1 tenant" : `${p.away.length} tenants`}</span> : undefined} />
            {loading ? (
              <p className="p-4 text-sm text-muted-2">Loading…</p>
            ) : p.away.length === 0 ? (
              <p className="p-4 text-sm text-muted-2">Nobody has said they are away.</p>
            ) : (
              <AwayList day={day} today={day === today} rows={p.away.map(({ name, period }) => ({ name, period }))} />
            )}
          </section>

          {upcoming.some((a) => nameOf(a)) && (
            <section className="admin-card overflow-hidden rounded-2xl">
              <CardHead title="Going away later" icon={Plane} />
              <AwayList day={day} today={day === today} rows={upcoming.flatMap((a) => { const name = nameOf(a); return name ? [{ name, period: a }] : []; })} />
            </section>
          )}
        </div>
      </div></div>
    </>
  );
}

/** Whole days from one day key to another. */
const daysBetween = (from: number, to: number) => Math.round((dayStart(to).getTime() - dayStart(from).getTime()) / DAY_MS);
const short = (key: number) => dayStart(key).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Who is away, from when to when, when they are back (or leave), and their note. */
function AwayList({ rows, day, today }: { rows: { name: string; period: AwayPeriod }[]; day: number; today: boolean }) {
  const next = today ? "tomorrow" : "the next day";
  return (
    <ul className="divide-y divide-ink/[0.07] text-sm">
      {rows.map(({ name, period }) => {
        const leaves = daysBetween(day, period.from);
        const back = daysBetween(day, period.to) + 1;
        return (
          <li key={period.id} className="px-4 py-3">
            <span className="flex items-start justify-between gap-3">
              <span className="font-bold">{name}</span>
              <span className="shrink-0 text-xs font-semibold text-muted-2">
                {leaves > 0 ? (leaves === 1 ? `Leaves ${next}` : `Leaves in ${leaves} days`) : back === 1 ? `Back ${next}` : `Back in ${back} days`}
              </span>
            </span>
            <span className="block text-xs tabular-nums">
              {short(period.from)} to {dateIN(dayStart(period.to).getTime())}
            </span>
            {period.note && <span className="mt-0.5 block text-xs text-muted-2">“{period.note}”</span>}
          </li>
        );
      })}
    </ul>
  );
}
