"use client"

import * as React from "react"
import { cn } from "cn"
import { Select as SelectPrimitive } from "radix-ui"
import { ChevronDownIcon, CheckIcon, ChevronUpIcon } from "lucide-react"
import { SlideThumb } from "@/components/ui/slide-thumb"

function Select({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Root>) {
  return <SelectPrimitive.Root data-slot="select" {...props} />
}

function SelectGroup({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("scroll-my-1 p-1", className)}
      {...props}
    />
  )
}

function SelectValue({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
  size?: "sm" | "default"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "flex w-fit items-center justify-between gap-2 rounded-[14px] border-[1.5px] border-input bg-white/70 py-2 pr-3 pl-4 text-sm font-semibold text-foreground whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-12 data-[size=sm]:h-10 data-[size=sm]:rounded-[min(var(--radius-md),10px)] *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="pointer-events-none size-4 text-primary" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  className,
  children,
  position = "popper",
  align = "start",
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        data-align-trigger={position === "item-aligned"}
        className={cn(
          "relative z-50 max-h-[min(22rem,var(--radix-select-content-available-height))] min-w-44 origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-[20px] glass-menu text-foreground duration-200 ease-emphasized data-closed:duration-100 data-closed:ease-exit data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98] data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-[0.98]",
          className,
        )}
        position={position}
        align={align}
        sideOffset={position === "popper" ? sideOffset : undefined}
        {...props}
      >
        <SelectPrimitive.Viewport
          data-position={position}
          className={cn(
            // The scroll padding keeps a row reached by keyboard clear of the scroll cues.
            "flex scroll-py-7 flex-col gap-1 p-2",
            position === "popper" && "w-full min-w-(--radix-select-trigger-width)"
          )}
        >
          <SlideThumb menu className="thumb-tint rounded-xl" />
          {children}
        </SelectPrimitive.Viewport>
        <SelectScrollCues />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn("px-2 py-1 text-xs text-muted-foreground", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        "relative z-[1] flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-xl py-2 pr-10 pl-3 text-sm font-semibold text-ink outline-hidden transition-colors select-none focus:text-brand-dark data-[state=checked]:font-bold data-[state=checked]:text-brand-dark not-data-[variant=destructive]:focus:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute right-3 flex size-4 items-center justify-center text-brand">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="pointer-events-none size-4" strokeWidth={2.6} />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

/**
 * A fade and a chevron at an edge of the list while there are more rows that way.
 * They lie over the list and take no room, so rows never move when one comes or goes.
 * (Radix's own scroll buttons are laid out in the list and re-scroll it to the focused
 * row as they appear, which made a long list jump under the pointer.)
 */
function SelectScrollCues() {
  const up = React.useRef<HTMLDivElement>(null)
  const down = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const viewport = up.current?.parentElement?.querySelector<HTMLElement>("[data-radix-select-viewport]")
    // While the select is closed Radix keeps its rows in a detached fragment: nothing to watch.
    if (!viewport?.isConnected) return
    const update = () => {
      up.current?.toggleAttribute("data-show", viewport.scrollTop > 0)
      down.current?.toggleAttribute("data-show", Math.ceil(viewport.scrollTop) < viewport.scrollHeight - viewport.clientHeight)
    }
    update()
    viewport.addEventListener("scroll", update, { passive: true })
    const sized = new ResizeObserver(update)
    sized.observe(viewport)
    const rows = new MutationObserver(update)
    rows.observe(viewport, { childList: true, subtree: true })
    return () => {
      viewport.removeEventListener("scroll", update)
      sized.disconnect()
      rows.disconnect()
    }
  }, [])

  const cue =
    "pointer-events-none absolute inset-x-0 z-10 flex h-7 justify-center from-white/95 from-40% to-white/0 text-muted-foreground opacity-0 transition-opacity duration-150 data-show:opacity-100 motion-reduce:transition-none"
  return (
    <>
      <div ref={up} aria-hidden data-slot="select-scroll-cue" className={cn(cue, "top-0 items-start bg-linear-to-b pt-1")}>
        <ChevronUpIcon className="size-4" />
      </div>
      <div ref={down} aria-hidden data-slot="select-scroll-cue" className={cn(cue, "bottom-0 items-end bg-linear-to-t pb-1")}>
        <ChevronDownIcon className="size-4" />
      </div>
    </>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
