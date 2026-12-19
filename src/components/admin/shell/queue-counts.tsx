"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { ADMIN_CHANGED } from "@/components/admin/ui";
import { adminFetch } from "@/lib/client/admin-api";
import type { AdminAttentionCounts } from "@/types/api";
import { queueBadges, type Badge } from "./nav";

type Badges = Record<string, Badge | undefined>;
const QueueCtx = createContext<Badges>({});
export const useQueueBadges = () => useContext(QueueCtx);

const POLL_MS = 5 * 60_000;

/**
 * How much waits in each queue, from GET /overview/attention: only the queue counts, not the whole
 * overview (kept 30 seconds on the server). Polls every five minutes, and recounts right after an
 * action so a cleared queue drops at once.
 */
export function QueueCountsProvider({ children }: { children: React.ReactNode }) {
  const [badges, setBadges] = useState<Badges>({});
  useEffect(() => {
    let alive = true;
    const load = (fresh: boolean) =>
      adminFetch<AdminAttentionCounts>(fresh ? "/overview/attention?fresh=1" : "/overview/attention").then(
        (o) => alive && setBadges(queueBadges(o.attention, o.queuesCapped)),
        () => {}, // counts are a hint; the pages themselves show load errors
      );
    void load(false);
    const timer = setInterval(() => void load(false), POLL_MS);
    let pending: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(pending);
      pending = setTimeout(() => void load(true), 400); // one recount for a burst of actions
    };
    window.addEventListener(ADMIN_CHANGED, onChange);
    return () => {
      alive = false;
      clearInterval(timer);
      clearTimeout(pending);
      window.removeEventListener(ADMIN_CHANGED, onChange);
    };
  }, []);
  return <QueueCtx.Provider value={badges}>{children}</QueueCtx.Provider>;
}

/** A queue count next to a nav item: brand red when something is overdue, quiet otherwise. */
export function CountBadge({ badge, className = "" }: { badge: Badge | undefined; className?: string }) {
  if (!badge) return null;
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums ${
        badge.urgent ? "bg-brand text-white" : "bg-white text-brand-dark ring-1 ring-blush-line"
      } ${className}`}
    >
      {badge.text}
      <span className="sr-only"> waiting</span>
    </span>
  );
}
