/**
 * Hold and slide, as on an iOS tab bar: hold an item (or drag sideways along a row that doesn't
 * itself scroll), and the highlight follows the finger; letting go picks the item under it.
 * A quick tap, a swipe that scrolls and a mouse are left to the browser.
 */
export type Box = { x: number; y: number; w: number; h: number };

const HOLD_MS = 220;
/** A finger that has moved this far isn't holding still. */
const SLOP_PX = 6;
/** Letting go this far outside the row picks nothing. */
const LEAVE_PX = 72;

const ITEMS = 'a[href],button,[role="option"]';
const OFF = ':disabled,[aria-disabled="true"],[data-disabled]:not([data-disabled="false"])';

/** The box nearest to a point (the one it is in, if any); -1 when there are none. */
export function nearestBox(boxes: Box[], x: number, y: number): number {
  let best = -1;
  let least = Infinity;
  boxes.forEach((b, i) => {
    const d = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
    if (d < least) {
      least = d;
      best = i;
    }
  });
  return best;
}

/** The highlight of a `w`×`h` item centred under the finger, kept within the items. */
export function boxUnderFinger(boxes: Box[], over: Box, x: number, y: number): Box {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, Math.max(min, max)));
  return {
    x: clamp(x - over.w / 2, Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x + b.w)) - over.w),
    y: clamp(y - over.h / 2, Math.min(...boxes.map((b) => b.y)), Math.max(...boxes.map((b) => b.y + b.h)) - over.h),
    w: over.w,
    h: over.h,
  };
}

export function holdSlide(
  track: HTMLElement,
  { menu, boxOf, follow, drop }: {
    menu: boolean;
    boxOf: (el: HTMLElement) => Box;
    /** The finger moved: where the highlight goes. */
    follow: (to: Box) => void;
    /** Let go over `picked`, which is about to be clicked; or over nothing. */
    drop: (picked: HTMLElement | null) => void;
  },
): () => void {
  let touching = false;
  let held = false;
  let timer = 0;
  let id = 0;
  let start = { x: 0, y: 0 };
  let last = { x: 0, y: 0 };
  let first: HTMLElement | null = null;
  let over: HTMLElement | null = null;
  let wandered = false;
  let items: HTMLElement[] = [];
  let boxes: Box[] = [];

  /** A row that fits: dragging along it can't be meant to scroll it. */
  const fits = () => !menu && track.scrollWidth <= track.clientWidth + 1 && !!first && first.offsetWidth < track.clientWidth * 0.9;

  const mark = (next: HTMLElement | null) => {
    if (next === over) return;
    over?.removeAttribute("data-over");
    next?.setAttribute("data-over", "");
    over = next;
  };

  const move = () => {
    const r = track.getBoundingClientRect();
    const x = last.x - r.left - track.clientLeft + track.scrollLeft;
    const y = last.y - r.top - track.clientTop + track.scrollTop;
    const i = nearestBox(boxes, x, y);
    if (i < 0) return;
    mark(items[i]);
    if (over !== first) wandered = true;
    follow(boxUnderFinger(boxes, boxes[i], x, y));
  };

  const begin = () => {
    window.clearTimeout(timer);
    items = [...track.querySelectorAll<HTMLElement>(ITEMS)].filter((el) => el.offsetWidth > 0 && !el.matches(OFF));
    if (!first || !items.includes(first)) return;
    boxes = items.map(boxOf);
    held = true;
    track.setAttribute("data-held", "");
    move();
  };

  const end = (pick: boolean) => {
    window.clearTimeout(timer);
    touching = false;
    if (!held) return;
    held = false;
    const r = track.getBoundingClientRect();
    const near = last.x > r.left - LEAVE_PX && last.x < r.right + LEAVE_PX && last.y > r.top - LEAVE_PX && last.y < r.bottom + LEAVE_PX;
    // Slid away and back to where it began: a change of mind, in a tab row.
    const picked = pick && near && over && (menu || !wandered || over !== first || !over.matches("[aria-current],[aria-pressed='true'],[aria-selected='true'],[aria-checked='true'],[data-state='on']")) ? over : null;
    mark(null);
    track.removeAttribute("data-held");
    drop(picked);
    picked?.click();
  };

  const touchOf = (e: TouchEvent) => [...e.changedTouches].find((t) => t.identifier === id);

  const onStart = (e: TouchEvent) => {
    if (e.touches.length > 1) return end(false);
    const el = (e.target as Element).closest<HTMLElement>(ITEMS);
    if (!el || !track.contains(el)) return;
    const t = e.changedTouches[0];
    id = t.identifier;
    start = last = { x: t.clientX, y: t.clientY };
    first = el;
    wandered = false;
    touching = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(begin, HOLD_MS);
  };
  const onMove = (e: TouchEvent) => {
    const t = touchOf(e);
    if (!touching || !t) return;
    last = { x: t.clientX, y: t.clientY };
    if (!held) {
      const dx = Math.abs(last.x - start.x);
      const dy = Math.abs(last.y - start.y);
      if (Math.max(dx, dy) <= SLOP_PX) return;
      if (dx > dy && e.cancelable && fits()) begin();
      if (!held) return end(false); // the browser's: a scroll
    }
    if (e.cancelable) e.preventDefault();
    move();
  };
  const onEnd = (e: TouchEvent) => {
    if (!touchOf(e)) return;
    // Its own click would be a second one.
    if (held && e.cancelable) e.preventDefault();
    end(true);
  };
  const onCancel = () => end(false);
  // A long press would otherwise open the browser's link menu, or pick the link up.
  const onPress = (e: Event) => {
    if (touching) e.preventDefault();
  };

  track.setAttribute("data-hold", "");
  track.addEventListener("touchstart", onStart, { passive: true });
  track.addEventListener("touchmove", onMove, { passive: false });
  track.addEventListener("touchend", onEnd, { passive: false });
  track.addEventListener("touchcancel", onCancel);
  track.addEventListener("contextmenu", onPress);
  track.addEventListener("dragstart", onPress);
  return () => {
    window.clearTimeout(timer);
    mark(null);
    track.removeAttribute("data-held");
    track.removeAttribute("data-hold");
    track.removeEventListener("touchstart", onStart);
    track.removeEventListener("touchmove", onMove);
    track.removeEventListener("touchend", onEnd);
    track.removeEventListener("touchcancel", onCancel);
    track.removeEventListener("contextmenu", onPress);
    track.removeEventListener("dragstart", onPress);
  };
}
