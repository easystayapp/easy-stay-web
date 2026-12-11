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
