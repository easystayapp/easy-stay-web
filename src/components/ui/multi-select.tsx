"use client";

import { ChevronDownIcon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Checkbox } from "./checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

export interface MultiSelectOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Multi-select built from shadcn Popover + Command + Checkbox. Shows the
 * selection as removable chips inside the box.
 */
export function MultiSelect<T extends string>({
  options,
  value,
  onChange,
  placeholder = "Any",
  label,
  searchable = false,
  compact = false,
  className,
}: {
  options: MultiSelectOption<T>[];
  value: T[];
  onChange: (v: T[]) => void;
  placeholder?: string;
  label: string;
  searchable?: boolean;
  /** Smaller trigger for dense sidebars. */
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const toggle = (v: T) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  const selected = options.filter((o) => value.includes(o.value));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* The box is the look; the button under the chips opens the list, so each chip's remove is a real button of its own. */}
      <div
        className={cn(
          "relative flex w-full items-center gap-2 border-[1.5px] border-input bg-white font-semibold transition-colors has-[[data-slot=popover-trigger]:focus-visible]:border-ring has-[[data-slot=popover-trigger]:focus-visible]:ring-3 has-[[data-slot=popover-trigger]:focus-visible]:ring-ring/15 has-[[data-slot=popover-trigger][aria-expanded=true]]:border-ring",
          compact ? "min-h-10 rounded-xl py-1.5 pr-2.5 pl-2.5 text-[13px]" : "min-h-[50px] rounded-[14px] py-2 pr-3 pl-3 text-sm",
          className,
        )}
      >
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label={selected.length === 0 ? label : `${label}: ${selected.map((o) => o.label).join(", ")}`}
            // Over the border too, so the list lines up with the box.
            className="absolute -inset-[1.5px] cursor-pointer rounded-[inherit] outline-none"
          />
        </PopoverTrigger>
        <span className="pointer-events-none relative flex min-w-0 flex-1 flex-wrap gap-1.5">
          {selected.length === 0 ? (
            <span className="px-0.5 font-medium text-muted-foreground">{placeholder}</span>
          ) : (
            selected.map((o) => (
              <span key={o.value} className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-secondary py-0.5 pr-0.5 pl-2.5 text-xs font-bold text-secondary-foreground">
                <span className="truncate">{o.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${o.label}`}
                  onClick={() => {
                    toggle(o.value);
                    trigger.current?.focus();
                  }}
                  className="pointer-events-auto flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full outline-none hover:bg-blush-2 focus-visible:bg-blush-2 focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <XIcon aria-hidden className="size-3" />
                </button>
              </span>
            ))
          )}
        </span>
        <ChevronDownIcon aria-hidden className={cn("pointer-events-none relative size-4 shrink-0 text-primary transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")} />
      </div>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-56 gap-0 p-1.5"
        // Without a search box nothing inside takes focus, and the arrow keys only work from inside the list.
        onOpenAutoFocus={(e) => {
          if (searchable) return;
          e.preventDefault();
          list.current?.focus();
        }}
      >
        <Command ref={list} label={label} className="outline-none">
          {searchable && <CommandInput placeholder={`Search ${label.toLowerCase()}`} />}
          <CommandList label={label}>
            <CommandEmpty>Nothing matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const on = value.includes(o.value);
                return (
                  <CommandItem key={o.value} value={o.label} aria-checked={on} onSelect={() => toggle(o.value)} className={cn("gap-2.5 py-2 text-sm font-semibold", on && "font-bold text-brand-dark")}>
                    <Checkbox checked={on} tabIndex={-1} aria-hidden className="pointer-events-none" />
                    {o.label}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
          {value.length > 0 && (
            <div className="mx-1 mt-1.5 border-t border-border pt-1.5">
              <button
                type="button"
                onClick={() => {
                  onChange([]);
                  // This button goes away with the selection; keep the keyboard in the list.
                  list.current?.focus();
                }}
                className="w-full cursor-pointer rounded-[10px] px-2 py-2 text-left text-[13px] font-bold text-primary outline-none hover:bg-blush focus-visible:bg-blush"
              >
                Clear selection
              </button>
            </div>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
