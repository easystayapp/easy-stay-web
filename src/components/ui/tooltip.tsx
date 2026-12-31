"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { ReactElement } from "react";

/**
 * A short name for a control that shows only an icon, on hover and on keyboard focus. Touch screens
 * have neither, so the control still needs its own `aria-label` and a result that explains itself.
 */
export function Tooltip({ text, children }: { text: string; children: ReactElement }) {
  return (
    <TooltipPrimitive.Provider delayDuration={150}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger
          asChild
          // Focus handed back by a closing dialog isn't someone asking what the button is.
          onFocus={(e) => !e.currentTarget.matches(":focus-visible") && e.preventDefault()}
        >
          {children}
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side="top"
            sideOffset={6}
            collisionPadding={12}
            className="pointer-events-none z-[80] rounded-lg bg-ink px-2.5 py-1.5 text-xs font-semibold text-white shadow-[var(--shadow-sheet)] duration-150 ease-emphasized animate-in fade-in-0 slide-in-from-bottom-1 motion-reduce:slide-in-from-bottom-0"
          >
            {text}
            <TooltipPrimitive.Arrow className="fill-ink" width={10} height={5} />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
