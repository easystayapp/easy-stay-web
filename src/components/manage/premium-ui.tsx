"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { field } from "@/components/admin/ui";
import { type ExpenseCategory, type ItemKind, type StaffRole } from "@/lib/manage/premium";
import { monthLabel, nextMonth, previousMonth } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = { MAINTENANCE: "Maintenance", SALARIES: "Salaries", ELECTRICITY: "Electricity", WATER: "Water", INTERNET: "Internet", REPAIRS: "Repairs", OTHER: "Other" };
export const ROLE_LABEL: Record<StaffRole, string> = { COOK: "Cook", CLEANER: "Cleaner", SECURITY: "Security", MANAGER: "Manager", OTHER: "Other" };
export const ITEM_LABEL: Record<ItemKind, string> = {
  BED: "Bed", MATTRESS: "Mattress", AC: "AC", GEYSER: "Geyser", WATER_PURIFIER: "Water purifier", FAN: "Fan", FRIDGE: "Fridge", WASHING_MACHINE: "Washing machine", TV: "TV", WIFI_ROUTER: "Wi-Fi router", OTHER: "Other",
};

/** "All properties" or one; hidden when the owner has a single property and `all` is on. */
export function BuildingSelect({ d, value, onChange, all = true }: { d: Dashboard; value: string; onChange: (id: string) => void; all?: boolean }) {
  if (d.buildings.length < 2) return null;
  return (
    <select aria-label="Property" className={`${field} sm:w-52`} value={value} onChange={(e) => onChange(e.target.value)}>
      {all && <option value="">All properties</option>}
      {d.buildings.map((b) => <option key={b.building.id} value={b.building.id}>{b.building.name}</option>)}
    </select>
  );
}

const arrow = "flex size-9 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";

/** Previous / next month around the month's name. */
export function MonthStepper({ month, onChange, min, max }: { month: string; onChange: (m: string) => void; min?: string; max?: string }) {
  return (
    <div className="admin-card flex items-center gap-1 rounded-full p-1">
      <button type="button" className={arrow} disabled={min !== undefined && month <= min} onClick={() => onChange(previousMonth(month))}>
        <ChevronLeft className="size-4" aria-hidden />
        <span className="sr-only">Previous month</span>
      </button>
      <span className="min-w-36 text-center text-sm font-bold" aria-live="polite">{monthLabel(month)}</span>
      <button type="button" className={arrow} disabled={max !== undefined && month >= max} onClick={() => onChange(nextMonth(month))}>
        <ChevronRight className="size-4" aria-hidden />
        <span className="sr-only">Next month</span>
      </button>
    </div>
  );
}

/** What a live list says before it has rows: the error, or that it is loading. Null once loaded. */
export function LiveNote({ live, what }: { live: { data: unknown; error: string | null }; what: string }) {
  if (live.error) return <p role="alert" className="mb-4 text-sm font-semibold text-brand-dark">Couldn’t load {what}: {live.error}</p>;
  if (live.data === null) return <p className="mb-4 text-sm text-muted-2">Loading {what}…</p>;
  return null;
}

/** One big figure with a caption, as on the Rent page. */
export const Figure = ({ label, value, hint, tone = "ink" }: { label: string; value: string; hint?: string; tone?: "ink" | "ok" | "brand" }) => (
  <div>
    <dt className="text-xs text-muted-2">{label}</dt>
    <dd className={`text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums ${tone === "ok" ? "text-ok" : tone === "brand" ? "text-brand" : "text-ink"}`}>{value}</dd>
    {hint && <dd className="text-xs text-muted-2">{hint}</dd>}
  </div>
);
