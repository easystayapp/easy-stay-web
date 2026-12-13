"use client";

import { useCallback, useEffect, useState } from "react";
import type { PlanCatalog } from "@/lib/domain/plan-catalog";

/** One read per page load, shared by every component that shows a price. Dropped on failure so a retry reads again. */
let pending: Promise<PlanCatalog> | null = null;
let loaded: PlanCatalog | null = null;

function load(): Promise<PlanCatalog> {
  pending ??= fetch("/api/plans")
    .then((res) => (res.ok ? (res.json() as Promise<PlanCatalog>) : Promise.reject(new Error(`plans: ${res.status}`))))
    .then((c) => (loaded = c))
    .catch((err) => {
      pending = null;
      throw err;
    });
  return pending;
}

/**
 * The plan catalog saved in the admin console (GET /api/plans: public, cached for a minute).
 * `catalog` is null while it loads or if it couldn't be read: show no price rather than one that
 * may be out of date, and offer `retry` when `failed`.
 */
export function usePlanCatalog(): { catalog: PlanCatalog | null; failed: boolean; retry: () => void } {
  const [catalog, setCatalog] = useState<PlanCatalog | null>(loaded);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (c) => live && setCatalog(c),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return { catalog, failed, retry };
}
