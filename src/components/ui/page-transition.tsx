"use client";

import { usePathname } from "next/navigation";
import { ViewTransition } from "react";

/**
 * A navigation in a background tab (an auth redirect behind the sign-in popup, a token refresh)
 * still makes React start a view transition. The browser refuses it ("Transition was aborted
 * because of invalid state. Document hidden"), and React only ignores the older wordings of that
 * message, so it surfaced as a recoverable error. No one can see an animation in a hidden tab:
 * refuse up front instead. React runs this call in a try/catch and, when it throws, applies the
 * update at once without reporting anything.
 */
if (typeof document !== "undefined" && typeof document.startViewTransition === "function") {
  const start = document.startViewTransition as typeof document.startViewTransition & { esGuarded?: true };
  if (!start.esGuarded) {
    const guarded = function (this: Document, ...args: Parameters<typeof start>) {
      if (document.visibilityState === "hidden") throw new DOMException("Document hidden", "InvalidStateError");
      return start.apply(this, args);
    } as typeof start;
    guarded.esGuarded = true;
    document.startViewTransition = guarded;
  }
}

/**
 * Wraps a route's page in its template, so moving between pages is one view transition: the
 * old page leaves fast and the new one settles in. `focus` (the dashboards) also brings the
 * new page into focus behind the glass frame. The frame itself is named in globals.css and
 * holds still.
 *
 * Keyed by pathname: a template only re-mounts when its first child segment changes, which
 * would skip list → detail moves (/properties → /properties/[id], /manage/tenants → a tenant).
 * Filters and tabs change only the query string, so they never trigger it, and neither do
 * refreshes or in-page updates (`default="none"`). Browsers without view transitions get the
 * `.route-fade` fade instead.
 */
export function PageTransition({ focus = false, children }: { focus?: boolean; children: React.ReactNode }) {
  const path = usePathname();
  return (
    <ViewTransition key={path} enter={focus ? "route-in-focus" : "route-in"} exit="route-out" default="none">
      <div className="route-fade">{children}</div>
    </ViewTransition>
  );
}
