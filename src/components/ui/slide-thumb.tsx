"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { cx } from "@/lib/client/cx";
import { type Box, holdSlide } from "@/lib/client/hold-slide";

/** What marks the chosen item of a tab row, a pill row or a list of links. */
const CHOSEN = ':is([aria-pressed="true"],[aria-selected="true"],[aria-checked="true"],[aria-current="page"],[aria-current="true"],[data-state="on"])';
/** What marks the row a pointer or the arrow keys are on, in a menu. */
const ACTIVE_ROW = ':is([data-highlighted],[data-selected="true"],[role="option"][aria-selected="true"]:not([cmdk-item]))';
const WATCHED = ["aria-pressed", "aria-selected", "aria-checked", "aria-current", "data-state", "data-highlighted", "data-selected"];

/** Where `el` sits in `track`, before any transform (a dialog still zooming in), so never mid-animation. */
function boxIn(track: HTMLElement, el: HTMLElement): Box {
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = el; n && n !== track; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** The chosen item's place in tabs that are links, by `remember`: each of their pages draws its own row. */
const lastChosen = new Map<string, number>();

// On the server there is no layout to measure, and React warns about the layout effect.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * The highlight behind the chosen item, which glides to the next one as on iOS. Put it first inside
 * the row, tab list or menu it belongs to; it finds the chosen item by its ARIA state, so the items
 * stay plain buttons and links.
 *
 * Items keep a background of their own (`thumb-on…` in globals.css) for the server's render; it goes
 * clear once this is in place. On a touch screen it can also be held and slid (lib/client/hold-slide). A row wider than the screen also scrolls its chosen item to the middle.
 */
export function SlideThumb({
  menu = false,
  remember,
  as: Tag = "span",
  className,
}: {
  /** Follows the row being pointed at, not the one chosen. */
  menu?: boolean;
  /** For tabs that are links: a name, so the highlight starts from the tab of the page before. */
  remember?: string;
  /** "li" inside a list. */
  as?: "span" | "li";
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  useBrowserLayoutEffect(() => {
    const thumb = ref.current;
    const track = thumb?.parentElement;
    if (!thumb || !track) return;
    const query = menu ? ACTIVE_ROW : CHOSEN;
    if (getComputedStyle(track).position === "static") track.style.position = "relative";

    let at: Box | null = null;
    let item: HTMLElement | null = null;
    /** Under the finger, the highlight is the finger's; once let go it waits on its pick to be chosen. */
    let held = false;
    let waiting = false;
    let waited = 0;
    const sized = new ResizeObserver(() => place(false));
    sized.observe(track);

    const draw = (to: Box, slide: boolean) => {
      if (!slide) thumb.style.transition = "none";
      thumb.style.width = `${to.w}px`;
      thumb.style.height = `${to.h}px`;
      thumb.style.transform = `translate(${to.x}px, ${to.y}px) scale(var(--lift, 1))`;
      if (slide) return;
      void thumb.offsetWidth; // the jump is drawn before transitions come back
      thumb.style.transition = "";
    };

    const center = (to: Box, slide: boolean) => {
      // The row only: scrollIntoView would move the page too.
      if (menu || track.scrollWidth <= track.clientWidth + 1) return;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      track.scrollTo({ left: to.x - (track.clientWidth - to.w) / 2, behavior: slide && !still ? "smooth" : "instant" });
    };

    let gone = 0;
    const clear = () => {
      at = null;
      thumb.removeAttribute("data-on");
    };

    const place = (slide: boolean) => {
      if (held) return;
      const next = track.querySelector<HTMLElement>(query);
      if (waiting && next === item) return;
      waiting = false;
      if (next !== item) {
        if (item) sized.unobserve(item);
        if (next) sized.observe(next);
        item = next;
      }
      const to = next && next.offsetWidth > 0 ? boxIn(track, next) : null;
      if (!to) {
        // Nothing chosen (or the row isn't showing): fade out where it is, and appear afresh next time.
        // Between two rows of a menu there is a moment with neither: wait it out, so it slides across.
        window.clearTimeout(gone);
        gone = window.setTimeout(clear, menu ? 100 : 0);
        return;
      }
      window.clearTimeout(gone);
      if (at && at.x === to.x && at.y === to.y && at.w === to.w && at.h === to.h) return;
      draw(to, slide && at !== null);
      center(to, slide && at !== null);
      at = to;
      thumb.setAttribute("data-on", "");
      track.setAttribute("data-slide", "");
    };

    const letGo = holdSlide(track, {
      menu,
      boxOf: (el) => boxIn(track, el),
      follow: (to) => {
        held = true;
        window.clearTimeout(gone);
        window.clearTimeout(waited);
        draw(to, at !== null);
        at = to;
        thumb.setAttribute("data-on", "");
        track.setAttribute("data-slide", "");
      },
      drop: (picked) => {
        held = false;
        if (!picked) return place(true);
        at = boxIn(track, picked);
        draw(at, true);
        waiting = true;
        // A link's page can take a while. Anything still not chosen by then wasn't going to be.
        waited = window.setTimeout(() => {
          waiting = false;
          place(true);
        }, picked.matches("a") ? 4000 : 400);
      },
    });

    let frame = 0;
    const index = () => [...track.querySelectorAll("a")].findIndex((a) => a.matches(query));
    const from = remember === undefined ? undefined : lastChosen.get(remember);
    const before = from === undefined || from === index() ? undefined : track.querySelectorAll("a")[from];
    if (before) {
      at = boxIn(track, before);
      draw(at, false);
      thumb.setAttribute("data-on", "");
      track.setAttribute("data-slide", "");
      frame = requestAnimationFrame(() => {
        place(true);
        if (remember !== undefined) lastChosen.set(remember, index());
      });
    } else {
      place(false);
      if (remember !== undefined) lastChosen.set(remember, index());
    }

    const changed = new MutationObserver(() => {
      place(true);
      if (remember !== undefined) lastChosen.set(remember, index());
    });
    changed.observe(track, { subtree: true, childList: true, attributes: true, attributeFilter: WATCHED });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(gone);
      window.clearTimeout(waited);
      letGo();
      changed.disconnect();
      sized.disconnect();
      track.removeAttribute("data-slide");
    };
  }, [menu, remember]);

  return <Tag ref={ref as React.Ref<never>} aria-hidden role={Tag === "li" ? "presentation" : undefined} data-menu={menu || undefined} className={cx("slide-thumb", className)} />;
}
