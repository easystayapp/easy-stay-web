"use client";

import { ChevronDownIcon } from "lucide-react";
import { Select as SelectPrimitive } from "radix-ui";
import { SelectContent, SelectItem } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { field, useFieldNote } from "./ui";

/** Radix has no empty-valued items, and "All properties", "Not set" and the like are exactly that. */
const NONE = "__none__";

export type SelectOption<T extends string = string> = readonly [value: T, label: string];

/**
 * The dashboards' dropdown: a trigger that looks like every other field, and a list in the
 * product's own style instead of the operating system's menu. Numbers go in and out as strings.
 * A value that matches no option shows the placeholder.
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className,
  ...trigger
}: {
  value: T;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  /** Takes the cursor when it appears: for the first field of a dialog. */
  autoFocus?: boolean;
}) {
  const current = options.find(([v]) => v === value);
  // In a Field with a hint or an error, that text describes this control unless the caller named another.
  const note = useFieldNote();
  return (
    <SelectPrimitive.Root
      value={current ? value || NONE : ""}
      // Radix can report "" when the options change under a chosen value; that is never a choice here.
      onValueChange={(v) => v && onChange((v === NONE ? "" : v) as T)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        {...trigger}
        aria-describedby={trigger["aria-describedby"] ?? note?.id}
        aria-invalid={trigger["aria-invalid"] ?? (note?.invalid || undefined)}
        className={cn(
          field,
          "group/select flex cursor-pointer items-center justify-between gap-2 text-left data-[state=open]:border-coral/60 data-[state=open]:bg-white data-[state=open]:ring-4 data-[state=open]:ring-coral/15",
          "disabled:cursor-not-allowed disabled:opacity-60 data-placeholder:text-muted-2/80",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <SelectPrimitive.Value placeholder={placeholder}>{current?.[1]}</SelectPrimitive.Value>
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-2 transition-transform duration-150 group-data-[state=open]/select:rotate-180 motion-reduce:transition-none" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      {/* Above the dashboards' dialogs (z-60), which many of these sit in. */}
      <SelectContent className="z-[70] max-w-[min(26rem,calc(100vw-1rem))]" sideOffset={6}>
        {options.map(([v, label]) => (
          <SelectItem key={v} value={v || NONE} className="min-h-9 py-1.5 font-medium">
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </SelectPrimitive.Root>
  );
}
