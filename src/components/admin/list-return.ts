/**
 * How a detail page gets back to the list it was opened from, with the list's filters.
 *
 * The list remembers its own address (filters and all) in this tab, and how long the tab's history
 * was at that moment. The detail page reads it for its back link. When the history is exactly one
 * entry longer than it was, the list is the entry just before this one, so the link can step Back
 * (the browser restores the list as it was left); otherwise it is a plain link to the remembered address.
 */

const KEY = "easystay-admin:list:";

export interface ListReturn {
  /** The list's address: as it was left, or the plain one when nothing usable was kept. */
  href: string;
  /** The list is the history entry just before this page: going Back returns to it. */
  isPrevious: boolean;
}

/** What `rememberList` kept, read against the history as it is now. `list` is the list's own path ("/buildings"). */
export function readListReturn(raw: string | null, historyLength: number, list: string): ListReturn {
  const plain = { href: list, isPrevious: false };
  if (!raw) return plain;
  try {
    const kept = JSON.parse(raw) as { href?: unknown; len?: unknown };
    if (typeof kept.href !== "string" || typeof kept.len !== "number") return plain;
    // Only this list, at this path: never an address that merely starts the same, and never another site.
    if (kept.href !== list && !kept.href.startsWith(`${list}?`)) return plain;
    return { href: kept.href, isPrevious: historyLength === kept.len + 1 };
  } catch {
    return plain;
  }
}

/** For a list page, whenever its address changes: remember it for the pages opened from it. */
export function rememberList(list: string) {
  try {
    sessionStorage.setItem(KEY + list, JSON.stringify({ href: window.location.pathname + window.location.search, len: window.history.length }));
  } catch {
    // Storage switched off: the back link is the plain one.
  }
}

/** For a detail page: where its back link goes. Call it once, in the browser (a useState initialiser). */
export function listReturn(list: string): ListReturn {
  try {
    return readListReturn(sessionStorage.getItem(KEY + list), window.history.length, list);
  } catch {
    return { href: list, isPrevious: false };
  }
}
