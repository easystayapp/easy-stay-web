"use client";

/* eslint-disable @next/next/no-img-element -- food photos live on the Worker's storage host */
import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CardHead } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { MEALS } from "@/lib/manage/extras";
import type { Building } from "@/lib/manage/models";
import { foodDayKey, foodDayStart, recentFoodDays, withFoodPhoto } from "@/lib/stay/food";
import { uploadWorkerFile, useManage, useManageAction } from "./manage-context";

const dayLabel = (key: string) => new Date(foodDayStart(key)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

/**
 * A photo of each meal on the day it is served (buildings.foodPhotos), which tenants living there
 * see beside the menu; the last week stays on show. Each photo is saved as it is added, apart from
 * the menu's own Save. Under the shared rules only the owner can write them, so a caretaker looks.
 * `labels` names the meals ("BREAKFAST" → "Breakfast").
 */
/** The time, refreshed each minute and when the tab comes back: "today" must turn over at midnight on a page left open. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

export function FoodPhotosCard({ building, labels }: { building: Building; labels: Record<string, string> }) {
  const { repo, owns } = useManage();
  const now = useMinuteClock();
  const { busy, run } = useManageAction();
  /** The meal whose photo is on its way, so its tile shows it. */
  const [working, setWorking] = useState<string | null>(null);
  const mine = owns(building);
  const photos = building.foodPhotos;
  const today = foodDayKey(now);
  const earlier = recentFoodDays(photos, now).filter((d) => d !== today);

  /** Puts `file` up as the meal's photo of the day, or takes the photo down (null). One at a time: each save writes all the photos. */
  const change = async (meal: string, file: File | null) => {
    setWorking(meal);
    await run(
      async () => {
        const at = Date.now();
        const url = file ? (await uploadWorkerFile("properties", file)).url : null;
        // A new photo is of the day it is added, also when this page was opened the evening before.
        await repo.saveFoodPhotos(building, withFoodPhoto(photos, file ? foodDayKey(at) : today, meal, url, at));
      },
      file ? `${labels[meal]} photo added.` : `${labels[meal]} photo removed.`,
    );
    setWorking(null);
  };

  return (
    <section className="admin-card mt-4 rounded-2xl">
      <CardHead title="Today’s food photos" icon={Camera} right={<span className="text-xs text-muted-2">{dayLabel(today)}</span>} />
      <div className="p-4">
        <p className="mb-3 max-w-[65ch] text-sm text-muted-2">
          {mine ? "Add a photo of each meal as it is served. Tenants living here see it beside the menu, and it is saved as soon as it is added." : "Tenants living here see these beside the menu. Only the owner can add food photos for now."}
        </p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {MEALS.map((meal) => (
            <MealPhoto key={meal} name={labels[meal]} url={photos[today]?.[meal] ?? null} canChange={mine} busy={busy} working={working === meal} onChange={(file) => void change(meal, file)} />
          ))}
        </ul>
      </div>
      {earlier.length > 0 && (
        <div className="border-t border-ink/[0.07] p-4">
          <h3 className="mb-2 text-xs font-bold">Earlier this week</h3>
          <ul className="space-y-3">
            {earlier.map((d) => (
              <li key={d} className="flex flex-wrap items-start gap-x-4 gap-y-1.5">
                <span className="w-24 shrink-0 pt-1 text-xs font-semibold text-muted-2">{dayLabel(d)}</span>
                <span className="flex flex-wrap gap-2">
                  {MEALS.filter((meal) => photos[d][meal]).map((meal) => (
                    <a key={meal} href={photos[d][meal]} target="_blank" rel="noreferrer" className="block w-16 text-center text-[10px] font-semibold text-muted-2 no-underline hover:text-ink">
                      <img src={photos[d][meal]} alt={`${labels[meal]} on ${dayLabel(d)}`} loading="lazy" className="mb-0.5 aspect-square w-full rounded-lg bg-ink/[0.05] object-cover" />
                      {labels[meal]}
                    </a>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** One meal's photo of the day: the picture with Replace and Remove, or the place to add it. */
function MealPhoto({ name, url, canChange, busy, working, onChange }: { name: string; url: string | null; canChange: boolean; busy: boolean; working: boolean; onChange: (file: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const frame = "flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-xl";
  return (
    <li className="min-w-0">
      <p className="mb-1.5 text-xs font-bold">{name}</p>
      {working ? (
        <span className={`${frame} bg-blush text-brand`}><Spinner className="size-5" aria-label={`Saving the ${name.toLowerCase()} photo`} /></span>
      ) : url ? (
        <a href={url} target="_blank" rel="noreferrer" className={`${frame} bg-ink/[0.05]`}>
          <img src={url} alt={`${name} served today`} loading="lazy" className="size-full object-cover" />
        </a>
      ) : canChange ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className={`${frame} flex-col gap-1 border border-dashed border-ink/20 text-xs font-bold text-muted-2 hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand disabled:pointer-events-none disabled:opacity-55`}
        >
          <Camera className="size-4" aria-hidden /> Add photo
          <span className="sr-only"> of {name.toLowerCase()}</span>
        </button>
      ) : (
        <span className={`${frame} bg-ink/[0.04] text-xs text-muted-2`}>No photo yet</span>
      )}
      {url && canChange && (
        <span className="mt-1.5 flex flex-wrap gap-1.5">
          <Button size="xs" variant="neutral" disabled={busy} aria-label={`Replace the ${name.toLowerCase()} photo`} onClick={() => input.current?.click()}>Replace</Button>
          <Button size="xs" variant="ghost" disabled={busy} aria-label={`Remove the ${name.toLowerCase()} photo`} onClick={() => onChange(null)}>Remove</Button>
        </span>
      )}
      {canChange && (
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Emptied so that choosing the same picture again still counts as a change.
            e.target.value = "";
            if (file) onChange(file);
          }}
        />
      )}
    </li>
  );
}
