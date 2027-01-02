"use client";

import { Info } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { useHoverPopover } from "@/hooks/use-hover-popover";
import { cx } from "@/lib/client/cx";

/**
 * An ⓘ that holds supporting text off the page: it opens on hover with a mouse, and on tap or
 * Enter otherwise (a plain tooltip never opens on a phone). The text can hold a link.
 */
export function InfoTip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const tip = useHoverPopover();
  return (
    <PopoverPrimitive.Root {...tip.root}>
      <PopoverPrimitive.Trigger
        aria-label={label}
        {...tip.trigger}
        className={cx(
          "relative inline-flex size-6 shrink-0 pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-[''] items-center justify-center rounded-full align-middle text-muted-foreground transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-brand data-[state=open]:text-ink",
          className,
        )}
      >
        <Info aria-hidden className="size-4" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          sideOffset={6}
          collisionPadding={12}
          {...tip.content}
          className="z-[80] max-w-[280px] rounded-xl bg-ink px-4 py-3 text-sm leading-relaxed text-white shadow-[var(--shadow-sheet)] outline-none duration-200 ease-emphasized data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:slide-in-from-bottom-1 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-100 origin-(--radix-popover-content-transform-origin) motion-reduce:zoom-in-100 motion-reduce:slide-in-from-bottom-0 [&_a]:font-bold [&_a]:text-white [&_a]:underline"
        >
          {children}
          <PopoverPrimitive.Arrow className="fill-ink" width={12} height={6} />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
