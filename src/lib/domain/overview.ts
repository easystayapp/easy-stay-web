import type { AdminAttention } from "@/types/api";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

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
