import type { AdminAttention } from "@/types/api";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** The last `n` calendar days in India time, oldest first, ending today: "YYYY-MM-DD" with [start, end) in epoch ms. */
export function istLastDays(now: Date, n: number): { day: string; start: number; end: number }[] {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const today = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return Array.from({ length: n }, (_, i) => {
    const midnight = today - (n - 1 - i) * 86_400_000;
    return { day: new Date(midnight).toISOString().slice(0, 10), start: midnight - IST_OFFSET_MS, end: midnight + 86_400_000 - IST_OFFSET_MS };
  });
}

/** The periods the admin overview can cover, in days. 7 is the default. */
export const OVERVIEW_RANGES = [7, 28, 90] as const;
export type OverviewRange = (typeof OVERVIEW_RANGES)[number];
export const DEFAULT_OVERVIEW_RANGE: OverviewRange = 7;

/** A `?days=` / `?range=` value as a range: missing means the default, anything unknown is null. */
export function parseOverviewRange(raw: string | null | undefined): OverviewRange | null {
  if (raw == null || raw === "") return DEFAULT_OVERVIEW_RANGE;
  return OVERVIEW_RANGES.find((r) => String(r) === raw.trim()) ?? null;
}

/** How the trend is split: one point a day up to 28 days, one a week beyond (13 weeks for 90 days). */
export function overviewBucket(days: OverviewRange): "day" | "week" {
  return days > 28 ? "week" : "day";
}

/**
 * The trend's buckets for a range, oldest first, each [start, end) in epoch ms and named by its
 * first India-time day. Daily: the last `days` days. Weekly: ceil(days / 7) whole weeks, the last
 * one ending today, so 90 days is 13 weeks (91 days) and every point covers the same length.
 * Each bucket costs one count per measure, so 90 days is 13 × 8 counts, not 90 × 8.
 */
export function istBuckets(now: Date, days: OverviewRange): { day: string; start: number; end: number }[] {
  if (overviewBucket(days) === "day") return istLastDays(now, days);
  const all = istLastDays(now, Math.ceil(days / 7) * 7);
  return Array.from({ length: all.length / 7 }, (_, i) => ({ day: all[i * 7].day, start: all[i * 7].start, end: all[i * 7 + 6].end }));
}

/** [start, end) of the calendar month `now` falls in, in India time, as epoch ms. */
export function istMonthRange(now: Date): [number, number] {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  return [Date.UTC(y, m, 1) - IST_OFFSET_MS, Date.UTC(y, m + 1, 1) - IST_OFFSET_MS];
}

/** Queues with a legal deadline. They lead the list whenever they have anything in them. */
const DEADLINE: (keyof AdminAttention)[] = ["overdueCases", "takedownsOpen"];
/** The rest, in the order the team should work through them. */
const WORK: (keyof AdminAttention)[] = ["openReports", "ownerRequests", "planRequests", "pendingVerifications", "openCases"];

export interface AttentionItem {
  key: keyof AdminAttention;
  count: number | null;
  /** Has items and a deadline: shown in red. */
  urgent: boolean;
}

/** Orders the queues: deadline queues with items, then other queues with items, then the empty or uncounted ones. */
export function attentionQueue(a: AdminAttention): AttentionItem[] {
  const items = [...DEADLINE, ...WORK].map((key) => ({ key, count: a[key], urgent: DEADLINE.includes(key) && (a[key] ?? 0) > 0 }));
  const waiting = (i: AttentionItem) => (i.count ?? 0) > 0;
  return [...items.filter((i) => i.urgent), ...items.filter((i) => !i.urgent && waiting(i)), ...items.filter((i) => !waiting(i))];
}
