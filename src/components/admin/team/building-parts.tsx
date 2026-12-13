import type { AdminBuildingRow } from "@/types/api";

/** buildings.kind, as the app stores it. */
export const KIND_LABEL: Record<string, string> = { PG: "PG", FLATS: "Flats & rooms" };
export const GENDER_LABEL: Record<string, string> = { MALE: "Men only", FEMALE: "Women only", ANYONE: "Anyone" };
export const UNIT_TYPE_LABEL: Record<string, string> = { PG_HOSTEL: "PG room", FLAT: "Flat", ROOM: "Room" };

export const COMPLAINT_CATEGORY: Record<string, string> = {
  PLUMBING: "Plumbing", ELECTRICITY: "Electricity", CLEANING: "Cleaning", FOOD: "Food", FURNITURE: "Furniture", WIFI: "Wi-Fi", OTHER: "Other",
};
export const COMPLAINT_STATUS: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "Being fixed", RESOLVED: "Resolved" };
export const complaintTone = (s: string) => (s === "RESOLVED" ? ("green" as const) : s === "IN_PROGRESS" ? ("blue" as const) : ("amber" as const));

/** Caretakers were added but the owner's Multi-user plan has run out, so they can't work. */
export const teamPaused = (b: Pick<AdminBuildingRow, "caretakers" | "teamUntil">, now: number) => b.caretakers > 0 && b.teamUntil <= now;

/** "6 of 8" with a bar. */
export function Occupancy({ occupied, spaces }: { occupied: number; spaces: number }) {
  const share = spaces ? occupied / spaces : 0;
  return (
    <span className="block">
      <span className="block text-sm font-semibold tabular-nums">
        {occupied} <span className="font-normal text-muted-2">of {spaces}</span>
      </span>
      <span
        className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ink/[0.08]"
        role="img"
        aria-label={spaces ? `${Math.round(share * 100)}% occupied` : "No rooms added"}
      >
        <span className={`block h-full rounded-full ${share >= 0.9 ? "bg-ok" : share >= 0.5 ? "bg-brand" : "bg-warn"}`} style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
    </span>
  );
}
