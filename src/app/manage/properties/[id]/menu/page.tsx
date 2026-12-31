"use client";

import { ArrowLeft, Copy, UtensilsCrossed } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CardHead, ConfirmButton, EmptyState, field } from "@/components/admin/ui";
import { FoodPhotosCard } from "@/components/manage/food-photos";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { MealTimeField } from "@/components/manage/time-field";
import { Screen, Toolbar } from "@/components/manage/ui";
import { useUnsavedGuard } from "@/components/manage/use-unsaved-guard";
import { Button } from "@/components/ui/button";
import { MAX_MENU_ITEMS, MEALS, MENU_DAYS, copyDayToAll, menuDayOf, setMeal } from "@/lib/manage/extras";
import type { Building, FoodMenuDoc } from "@/lib/manage/models";
import { findBuilding } from "@/lib/manage/views";

const DAY_LABEL: Record<string, string> = { MON: "Monday", TUE: "Tuesday", WED: "Wednesday", THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday" };
const MEAL_LABEL: Record<string, string> = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Snacks", DINNER: "Dinner" };
/** The week as text, in a fixed order, to tell an edited menu from the saved one. */
const signature = (m: FoodMenuDoc) => JSON.stringify(MENU_DAYS.map((d) => MEALS.map((meal) => (m[d]?.[meal] ? [m[d][meal].items, m[d][meal].time] : null))));

export default function FoodMenu() {
  const { id } = useParams<{ id: string }>();
  const { data } = useManage();
  const b = data ? findBuilding(data, id) : null;
  return (
    <Screen title="Weekly food menu" description={b ? `${b.building.name}. Shown to tenants and on this property’s listings.` : undefined}>
      {() => (b ? <Editor key={b.building.id} building={b.building} /> : <EmptyState title="Property not found">It may have been removed on another device.</EmptyState>)}
    </Screen>
  );
}

function Editor({ building }: { building: Building }) {
  const router = useRouter();
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const [menu, setMenu] = useState<FoodMenuDoc>(building.foodMenu);
  const [day, setDay] = useState<string>(() => menuDayOf(now));
  // On a phone the day row scrolls sideways: keep the chosen day (today, at first) in view, without moving the page.
  const days = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = days.current;
    const on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [day]);
  const back = `/manage/properties/${building.id}`;
  // Edited and not saved: the browser asks before the tab closes, and the back link asks before it leaves.
  const [saved, setSaved] = useState(false);
  const { confirmLeave } = useUnsavedGuard(!saved && signature(menu) !== signature(building.foodMenu), "Leave without saving the menu? Your changes will be lost.");
  const filledToday = Object.keys(menu[day] ?? {}).length;
  /** Days other than the one shown that already have a meal: "Copy to every day" would replace them. */
  const otherDays = MENU_DAYS.filter((d) => d !== day && Object.keys(menu[d] ?? {}).length > 0).length;
  const copy = () => setMenu((m) => copyDayToAll(m, day));

  const save = async () => {
    // Trimmed and capped; a meal left blank comes off its day.
    let clean: FoodMenuDoc = {};
    for (const d of MENU_DAYS) for (const meal of MEALS) if (menu[d]?.[meal]) clean = setMeal(clean, d, meal, menu[d][meal].items, menu[d][meal].time);
    if (await run(() => repo.saveFoodMenu(building, clean), "Menu saved.")) {
      setSaved(true);
      router.push(back);
    }
  };

  if (!building.food) {
    return <EmptyState title="This property doesn’t serve food">Switch on “Food” in the property’s details to add a menu.</EmptyState>;
  }

  return (
    <>
      <Toolbar>
        <Link href={back} onClick={confirmLeave} className="flex items-center gap-1.5 text-sm font-bold"><ArrowLeft className="size-4" aria-hidden /> {building.name}</Link>
        <Button size="sm" loading={busy} onClick={() => void save()}>Save menu</Button>
      </Toolbar>

      <div ref={days} role="group" aria-label="Day" className="admin-card relative mb-4 inline-flex max-w-full overflow-x-auto rounded-full p-1">
        {MENU_DAYS.map((d) => {
          const filled = Object.keys(menu[d] ?? {}).length;
          return (
            <button
              key={d}
              type="button"
              aria-pressed={d === day}
              onClick={() => setDay(d)}
              className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-bold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${d === day ? "bg-brand text-white" : "text-muted-2 hover:bg-blush hover:text-brand-dark"}`}
            >
              {DAY_LABEL[d].slice(0, 3)}
              <span className="sr-only">: {filled} of 4 meals set</span>
              {filled > 0 && d !== day && <span aria-hidden className="ml-1.5 inline-block size-1.5 rounded-full bg-ok align-middle" />}
            </button>
          );
        })}
      </div>

      <section className="admin-card rounded-2xl">
        <CardHead
          title={DAY_LABEL[day]}
          icon={UtensilsCrossed}
          right={
            // With other days already filled in, the copy replaces them: that takes a second tap.
            otherDays > 0 ? (
              <ConfirmButton size="xs" confirmText={`Yes, replace ${otherDays === 1 ? "the other day" : `${otherDays} other days`}`} disabled={filledToday === 0} onConfirm={copy}>
                <Copy aria-hidden /> Copy to every day
              </ConfirmButton>
            ) : (
              <Button size="xs" variant="ghost" disabled={filledToday === 0} onClick={copy}>
                <Copy aria-hidden /> Copy to every day
              </Button>
            )
          }
        />
        <ul className="divide-y divide-ink/[0.07]">
          {MEALS.map((meal) => {
            const entry = menu[day]?.[meal];
            return (
              <li key={meal} className="px-5 py-4">
                <p className="mb-2 text-sm font-bold">{MEAL_LABEL[meal]}</p>
                <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_17rem]">
                  <label className="block min-w-0">
                    <span className="mb-1 block text-[11px] font-semibold text-muted-2">What is served</span>
                    <input
                      className={field}
                      aria-label={`${MEAL_LABEL[meal]} on ${DAY_LABEL[day]}: what is served`}
                      placeholder="e.g. Idli, sambar, chutney"
                      maxLength={MAX_MENU_ITEMS}
                      value={entry?.items ?? ""}
                      onChange={(e) => setMenu((m) => (e.target.value === "" ? setMeal(m, day, meal, "", "") : { ...m, [day]: { ...m[day], [meal]: { items: e.target.value, time: entry?.time ?? "" } } }))}
                    />
                  </label>
                  {/* The time is kept as the text tenants read ("8:00 AM – 9:30 AM"); a meal has one once it has dishes. */}
                  <MealTimeField
                    label={`${MEAL_LABEL[meal]} on ${DAY_LABEL[day]}`}
                    disabled={!entry}
                    text={entry?.time ?? ""}
                    onChange={(time) => setMenu((m) => ({ ...m, [day]: { ...m[day], [meal]: { items: entry?.items ?? "", time } } }))}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="mt-3 text-sm text-muted-2">A meal with nothing written is left off that day. Save when the week is done.</p>

      <FoodPhotosCard building={building} labels={MEAL_LABEL} />
    </>
  );
}
