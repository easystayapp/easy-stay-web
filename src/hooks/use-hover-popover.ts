"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

/**
 * A popover that opens on hover with a mouse, and on tap or Enter otherwise (a plain tooltip never
 * opens on a phone). Spread `root`, `trigger` and `content` on the matching popover parts.
 */
export function useHoverPopover() {
  const [open, setOpen] = useState(false);
  const pointer = useRef<string>("");
  /** Opened from the keyboard: only then is the focus ring wanted back on the trigger. */
  const byKey = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = () => {
    window.clearTimeout(timer.current);
    byKey.current = false;
    setOpen(true);
  };
  // Late enough for the mouse to cross the gap between the two.
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 150);
  };
  const hover = {
    onPointerEnter: (e: PointerEvent) => void (e.pointerType === "mouse" && show()),
    onPointerLeave: (e: PointerEvent) => void (e.pointerType === "mouse" && hide()),
  };
  return {
    root: { open, onOpenChange: setOpen },
    trigger: {
      ...hover,
      onPointerDown: (e: PointerEvent) => {
        pointer.current = e.pointerType;
        byKey.current = false;
      },
      onKeyDown: () => void (byKey.current = true),
      // With a mouse, hover already opened it: a click shouldn't close it again.
      onClick: (e: MouseEvent) => void (pointer.current === "mouse" && e.detail > 0 && e.preventDefault()),
    },
    content: { ...hover, onOpenAutoFocus: (e: Event) => e.preventDefault(), onCloseAutoFocus: (e: Event) => void (!byKey.current && e.preventDefault()) },
  };
}
