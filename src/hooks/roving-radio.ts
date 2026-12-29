/**
 * Keyboard behaviour for radio groups made of buttons (`role="radiogroup"` around
 * `role="radio"`), as the ARIA pattern asks: one tab stop for the group, and the arrow keys
 * move to the next option, choose it and focus it.
 */
import type { KeyboardEvent } from "react";

/**
 * Where `key` moves from option `from` (-1: none chosen), skipping options that can't be chosen
 * (`enabled[i]` false). Null when the key isn't a radio key or there is nowhere to go.
 */
export function nextRadioIndex(enabled: readonly boolean[], from: number, key: string): number | null {
  const n = enabled.length;
  if (key === "Home" || key === "End") {
    const i = key === "Home" ? enabled.indexOf(true) : enabled.lastIndexOf(true);
    return i >= 0 ? i : null;
  }
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (!step || !n) return null;
  // With nothing chosen, forward starts at the first option and backward at the last.
  const start = from >= 0 && from < n ? from : step > 0 ? -1 : n;
  for (let i = 1; i <= n; i++) {
    const k = (((start + step * i) % n) + n) % n;
    if (enabled[k]) return k === from ? null : k;
  }
  return null;
}

/** The option that takes Tab: the chosen one, else the first that can be chosen (-1: none can). */
export function radioTabStop(enabled: readonly boolean[], checked: number): number {
  return checked >= 0 && enabled[checked] ? checked : enabled.indexOf(true);
}

/**
 * `onKeyDown` for the `role="radiogroup"` element: on an arrow key (or Home/End) focuses the
 * option it lands on and calls `onPick` with its position among the group's radios.
 */
export function onRadioGroupKeyDown(e: KeyboardEvent<HTMLElement>, onPick: (index: number) => void) {
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  const focused = radios.indexOf(document.activeElement as HTMLButtonElement);
  const from = focused >= 0 ? focused : radios.findIndex((r) => r.getAttribute("aria-checked") === "true");
  const to = nextRadioIndex(radios.map((r) => !r.disabled), from, e.key);
  if (to == null) return;
  e.preventDefault();
  radios[to].focus();
  onPick(to);
}
