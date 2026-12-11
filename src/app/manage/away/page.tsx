"use client";

import { ChevronLeft, ChevronRight, Plane, Utensils } from "lucide-react";
import { useState } from "react";
import { CardHead, EmptyState, field } from "@/components/admin/ui";
import { useLive, useManage } from "@/components/manage/manage-context";
import { Screen, Toolbar, dateIN } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { type AwayPeriod, type MealSkip, dayKey, dayKeyOf, dayStart, placeDay } from "@/lib/manage/community";
import { DAY_MS } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";

const MEAL_LABEL: Record<string, string> = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Snacks", DINNER: "Dinner" };
const arrow = "flex size-9 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";
/** How far the cook can look: a week back, two weeks ahead. */
const BACK = 7;
const AHEAD = 14;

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
        {d.buildings.length > 1 && (
          <select aria-label="Property" className={`${field} sm:w-52`} value={building.id} onChange={(e) => setBuildingId(e.target.value)}>
            {d.buildings.map((b) => <option key={b.building.id} value={b.building.id}>{b.building.name}</option>)}
          </select>
        )}
      </Toolbar>

      {error && <p role="alert" className="mb-4 text-sm font-semibold text-brand-dark">Couldn’t load this day: {error}</p>}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="admin-card rounded-2xl">
          <CardHead title="Meals" icon={Utensils} right={<span className="text-xs text-muted-2">{p.living} living here</span>} />
          {!building.food ? (
            <p className="p-4 text-sm text-muted-2">{building.name} doesn’t serve food. Switch food on in the property’s details to count plates here.</p>
          ) : loading ? (
            <p className="p-4 text-sm text-muted-2">Loading…</p>
          ) : (
            <ul className="divide-y divide-ink/[0.07] text-sm">
              {p.meals.map((m) => (
                <li key={m.meal} className="flex items-start justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="block font-bold">{MEAL_LABEL[m.meal] ?? m.meal}</span>
                    <span className="block text-xs text-muted-2">
                      {m.skipping.length === 0 && m.away.length === 0 ? "Everyone eats" : [m.skipping.length > 0 ? `Skipping: ${m.skipping.join(", ")}` : null, m.away.length > 0 ? `Away: ${m.away.join(", ")}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-2xl leading-none font-bold tabular-nums">{Math.max(0, m.eating)}</span>
                    <span className="block text-xs text-muted-2">{m.eating === 1 ? "plate" : "plates"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">Tenants who aren’t on the EasyStay app can’t say, so they count as eating.</p>
        </section>

        <div className="space-y-4">
          <section className="admin-card rounded-2xl">
            <CardHead title={`Away ${day === today ? "today" : "that day"}`} icon={Plane} right={<span className="text-xs text-muted-2">{p.away.length}</span>} />
            {loading ? (
              <p className="p-4 text-sm text-muted-2">Loading…</p>
            ) : p.away.length === 0 ? (
              <p className="p-4 text-sm text-muted-2">Nobody has said they are away.</p>
            ) : (
              <ul className="divide-y divide-ink/[0.07] text-sm">
                {p.away.map(({ name, period }) => (
                  <li key={period.id} className="px-4 py-3">
                    <span className="block font-bold">{name}</span>
                    <span className="block text-xs text-muted-2">{dateIN(dayStart(period.from).getTime())} to {dateIN(dayStart(period.to).getTime())}{period.note ? ` · ${period.note}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {upcoming.some((a) => nameOf(a)) && (
            <section className="admin-card rounded-2xl">
              <CardHead title="Going away later" icon={Plane} />
              <ul className="divide-y divide-ink/[0.07] text-sm">
                {upcoming.map((a) => {
                  const name = nameOf(a);
                  return name ? (
                    <li key={a.id} className="px-4 py-3">
                      <span className="block font-bold">{name}</span>
                      <span className="block text-xs text-muted-2">{dateIN(dayStart(a.from).getTime())} to {dateIN(dayStart(a.to).getTime())}{a.note ? ` · ${a.note}` : ""}</span>
                    </li>
                  ) : null;
                })}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
