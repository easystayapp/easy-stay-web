"use client";

import { useRouter } from "next/navigation";
import { useCallback, type MouseEvent } from "react";

/**
 * A page's back arrow. Someone who arrives from a QR code, a shared link or a search has no
 * page of ours behind them: `history.back()` would leave the site (or do nothing). So the arrow
 * goes back only when the page before is ours, and otherwise opens the page's parent.
 */

/** Set once the visitor has moved from one page to another inside this tab (see `markMovedInApp`). */
let movedInApp = false;
/** Called by the site header whenever the address changes without a page load. */
export function markMovedInApp() {
  movedInApp = true;
}

export interface HistoryFacts {
  origin: string;
  /** Position among this site's entries in the tab (the Navigation API), or null where the browser lacks it. */
  navigationIndex: number | null;
  historyLength: number;
  movedInApp: boolean;
  referrer: string;
}

/** Whether the entry before this one belongs to this site. */
export function siteHistory(f: HistoryFacts): boolean {
  // The browser's own answer: only this site's entries are listed, in order.
  if (f.navigationIndex !== null) return f.navigationIndex > 0;
  if (f.historyLength <= 1) return false;
  if (f.movedInApp) return true;
  try {
    return !!f.referrer && new URL(f.referrer).origin === f.origin;
  } catch {
    return false;
  }
}

/** The address this tab's document was loaded at is not the one shown now: the visitor moved here inside the app. */
function leftTheLoadedPage(): boolean {
  try {
    const loaded = performance.getEntriesByType("navigation")[0]?.name;
    return !!loaded && new URL(loaded).pathname !== window.location.pathname;
  } catch {
    return false;
  }
}

export function hasSiteHistory(): boolean {
  if (typeof window === "undefined") return false;
  const entry = (window as { navigation?: { currentEntry?: { index?: number } | null } }).navigation?.currentEntry;
  return siteHistory({
    origin: window.location.origin,
    navigationIndex: typeof entry?.index === "number" && entry.index >= 0 ? entry.index : null,
    historyLength: window.history.length,
    movedInApp: movedInApp || leftTheLoadedPage(),
    referrer: document.referrer,
  });
}

/**
 * For a back arrow that is a real link to `fallback` (the page's parent): `onClick` goes back
 * instead when the page before is ours; `go` does the same for a button.
 */
export function useBack(fallback: string) {
  const router = useRouter();
  const go = useCallback(() => {
    if (hasSiteHistory()) router.back();
    else router.push(fallback);
  }, [router, fallback]);
  const onClick = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      // Leave new-tab clicks to the link itself.
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (!hasSiteHistory()) return;
      e.preventDefault();
      router.back();
    },
    [router],
  );
  return { go, onClick, href: fallback };
}
