"use client";

import type { Unsubscribe } from "firebase/firestore";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { type ExpenseCategory, type ItemKind, type StaffRole } from "@/lib/manage/premium";
import { monthLabel, nextMonth, previousMonth } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";
import { useLive } from "./manage-context";
import { buildingOptions } from "./ui";

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = { MAINTENANCE: "Maintenance", SALARIES: "Salaries", ELECTRICITY: "Electricity", WATER: "Water", INTERNET: "Internet", REPAIRS: "Repairs", OTHER: "Other" };
export const ROLE_LABEL: Record<StaffRole, string> = { COOK: "Cook", CLEANER: "Cleaner", SECURITY: "Security", MANAGER: "Manager", OTHER: "Other" };
export const ITEM_LABEL: Record<ItemKind, string> = {
  BED: "Bed", MATTRESS: "Mattress", AC: "AC", GEYSER: "Geyser", WATER_PURIFIER: "Water purifier", FAN: "Fan", FRIDGE: "Fridge", WASHING_MACHINE: "Washing machine", TV: "TV", WIFI_ROUTER: "Wi-Fi router", OTHER: "Other",
};

/** "All properties" or one; hidden when the owner has a single property and `all` is on. */
export function BuildingSelect({ d, value, onChange, all = true }: { d: Dashboard; value: string; onChange: (id: string) => void; all?: boolean }) {
  if (d.buildings.length < 2) return null;
  return (
    <Select aria-label="Property" className="sm:w-52" value={value} onChange={onChange} options={all ? [["", "All properties"], ...buildingOptions(d)] : buildingOptions(d)} />
  );
}

const arrow = "flex size-9 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";

/** Previous / next month around the month's name. `className` sizes the whole control (the name takes the spare room). */
export function MonthStepper({ month, onChange, min, max, className = "" }: { month: string; onChange: (m: string) => void; min?: string; max?: string; className?: string }) {
  return (
    <div className={`admin-card flex items-center gap-1 rounded-full p-1 ${className}`}>
      <button type="button" className={arrow} disabled={min !== undefined && month <= min} onClick={() => onChange(previousMonth(month))}>
        <ChevronLeft className="size-4" aria-hidden />
        <span className="sr-only">Previous month</span>
      </button>
      <span className="min-w-36 flex-1 text-center text-sm font-bold" aria-live="polite">{monthLabel(month)}</span>
      <button type="button" className={arrow} disabled={max !== undefined && month >= max} onClick={() => onChange(nextMonth(month))}>
        <ChevronRight className="size-4" aria-hidden />
        <span className="sr-only">Next month</span>
      </button>
    </div>
  );
}

/**
 * useLive, with `reload` to try again after the list failed to load. A live list stops listening
 * when it fails, and starts again only for a page that opens it afresh. If useLive hands back its
 * own way to start again (`retry` or `reload`), that is used; otherwise `reload` asks for the list
 * under a new key, which is that fresh start without leaving the page.
 */
export function useLiveRetry<T>(subscribe: (onData: (v: T) => void, onError: (e: Error) => void) => Unsubscribe, key: string) {
  const [tries, setTries] = useState(0);
  const live: { data: T | null; error: string | null; retry?: () => unknown; reload?: () => unknown } = useLive<T>(subscribe, tries === 0 ? key : `${key}#retry${tries}`);
  const own = live.retry ?? live.reload;
  return { data: live.data, error: live.error, reload: own ? () => void own() : () => setTries((n) => n + 1) };
}

/**
 * What a live list says before it has rows: the error, or that it is loading. Null once loaded.
 * With `reload` on the list (useLiveRetry gives one), the error offers "Try again".
 */
export function LiveNote({ live, what }: { live: { data: unknown; error: string | null; reload?: () => void }; what: string }) {
  if (live.error) {
    return (
      <p role="alert" className="mb-4 text-sm font-semibold text-brand-dark">
        Couldn’t load {what}: {live.error}
        {live.reload && (
          <>
            {" "}
            <button type="button" className="font-bold underline underline-offset-2" onClick={live.reload}>Try again</button>
          </>
        )}
      </p>
    );
  }
  if (live.data === null) return <p aria-busy className="mb-4 text-sm text-muted-2">Loading {what}…</p>;
  return null;
}

/** One big figure with a caption, as on the Rent page. `compact` sets it smaller on phones, for figures that sit two to a row. */
export const Figure = ({ label, value, hint, tone = "ink", compact = false }: { label: string; value: string; hint?: string; tone?: "ink" | "ok" | "brand"; compact?: boolean }) => (
  <div className="min-w-0">
    <dt className="text-xs text-muted-2">{label}</dt>
    <dd className={`text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums [overflow-wrap:anywhere] ${compact ? "max-sm:text-2xl" : ""} ${tone === "ok" ? "text-ok" : tone === "brand" ? "text-brand" : "text-ink"}`}>{value}</dd>
    {hint && <dd className="text-xs text-muted-2">{hint}</dd>}
  </div>
);
