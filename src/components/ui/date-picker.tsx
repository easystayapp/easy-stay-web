"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MONTHS, WEEKDAYS, addDays, addMonths, clampDay, dayKey, dayLabel, dayLabelLong, inRange, monthGrid, monthOf, parseDay, today, yearsBetween } from "@/lib/client/calendar";

const nav =
  "press flex size-8 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-ink/[0.05] focus-visible:outline-2 focus-visible:outline-coral disabled:pointer-events-none disabled:opacity-30";
const menu =
  "h-8 cursor-pointer appearance-none rounded-lg bg-transparent px-1.5 text-sm font-bold text-ink outline-none hover:bg-ink/[0.05] focus-visible:ring-2 focus-visible:ring-coral/40";

export interface DatePickerProps {
  /** "YYYY-MM-DD", as a date input gives it; "" when no day is picked. */
  value: string;
  onChange: (value: string) => void;
  /** Earliest and latest days that can be picked, "YYYY-MM-DD". */
  min?: string;
  max?: string;
  /** The form can't be sent without a day (checked by the browser, as for a date input). */
  required?: boolean;
  disabled?: boolean;
  id?: string;
  /** Read out with the field when there's no visible label tied to it by `id`. */
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  placeholder?: string;
  /** Classes for the field itself, e.g. the console's `field`. */
  className?: string;
}

/**
 * A day picked from a calendar, the same in every browser (a native date input looks and orders
 * day and month differently on each). Drop-in for `<input type="date">`: same "YYYY-MM-DD" value,
 * min, max and required. The calendar works by keyboard too: arrows move a day or a week, Page Up
 * and Page Down a month (with Shift, a year), Home and End the week's ends, Enter picks.
 */
export function DatePicker({ value, onChange, min, max, required, disabled, id, placeholder = "Pick a date", className, ...aria }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const picked = parseDay(value) ? value : "";
  // The day the keyboard is on, and so the month shown: the picked day, else today, kept within range.
  const [focus, setFocus] = useState(() => clampDay(picked || today(), min, max));
  const grid = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const shown = monthOf(focus);
  const now = today();

  const openWith = (next: boolean) => {
    if (next) setFocus(clampDay(picked || now, min, max));
    setOpen(next);
  };
  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
  };

  // Moving by keyboard inside the grid takes focus to the new day (also across a month).
  const keyboard = useRef(false);
  useEffect(() => {
    if (!open || !keyboard.current) return;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [open, focus]);

  const onKey = (e: React.KeyboardEvent) => {
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focus, e.shiftKey ? 12 : 1),
      Home: () => addDays(focus, -new Date(`${focus}T00:00`).getDay()),
      End: () => addDays(focus, 6 - new Date(`${focus}T00:00`).getDay()),
    };
    const go = step[e.key];
    if (!go) return;
    e.preventDefault();
    keyboard.current = true;
    setFocus(clampDay(go(), min, max));
  };
  // From the arrows and menus: the month changes, focus stays where the person is.
  const showMonth = (y: number, m: number) => {
    keyboard.current = false;
    setFocusDay(y, m);
  };
  const setFocusDay = (y: number, m: number) => setFocus(clampDay(dayKey(y, m, Math.min(parseDay(focus)!.d, new Date(y, m + 1, 0).getDate())), min, max));

  const prevMonth = addMonths(dayKey(shown.y, shown.m, 1), -1);
  const nextMonth = addMonths(dayKey(shown.y, shown.m, 1), 1);
  const canPrev = !min || addDays(dayKey(shown.y, shown.m, 1), -1) >= min;
  const canNext = !max || nextMonth <= max;
  const years = yearsBetween(min, max, shown.y);

  return (
    <Popover open={open} onOpenChange={openWith}>
      <span className="relative block">
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            type="button"
            id={id}
            disabled={disabled}
            aria-label={aria["aria-label"] ? `${aria["aria-label"]}: ${picked ? dayLabelLong(picked) : "no date picked"}` : undefined}
            // Not aria-invalid (a button can't carry it): the field's error text says what's wrong; this draws the red edge.
            data-invalid={aria["aria-invalid"] || undefined}
            className={cn("flex min-w-0 items-center gap-2 text-left tabular-nums disabled:cursor-not-allowed disabled:opacity-60 data-[invalid=true]:border-destructive", className)}
          >
            <CalendarDays aria-hidden className="size-4 shrink-0 text-muted-2" />
            <span className={cn("min-w-0 flex-1 truncate", picked ? "font-semibold" : "text-muted-2")}>{picked ? dayLabel(picked) : placeholder}</span>
          </button>
        </PopoverTrigger>
        {/* Lets the browser hold a required form back, as it would for a date input; its message points at the field. */}
        {required && (
          <input
            tabIndex={-1}
            aria-hidden
            required
            value={picked}
            onChange={() => {}}
            onFocus={() => trigger.current?.focus()}
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0"
          />
        )}
      </span>
      <PopoverContent align="start" className="z-[70] w-[17.5rem] gap-2 p-3" onOpenAutoFocus={(e) => {
        // Open on the day itself, so arrows work straight away.
        e.preventDefault();
        grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
      }}>
        <div className="flex items-center gap-1">
          <button type="button" className={nav} disabled={!canPrev} onClick={() => showMonth(monthOf(prevMonth).y, monthOf(prevMonth).m)} aria-label="Previous month">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <div className="flex min-w-0 flex-1 items-center justify-center">
            <select aria-label="Month" className={menu} value={shown.m} onChange={(e) => showMonth(shown.y, Number(e.target.value))}>
              {MONTHS.map((name, m) => (
                <option key={name} value={m} disabled={!inRange(dayKey(shown.y, m, new Date(shown.y, m + 1, 0).getDate()), min) || !inRange(dayKey(shown.y, m, 1), undefined, max)}>
                  {name}
                </option>
              ))}
            </select>
            <select aria-label="Year" className={cn(menu, "tabular-nums")} value={shown.y} onChange={(e) => showMonth(Number(e.target.value), shown.m)}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className={nav} disabled={!canNext} onClick={() => showMonth(monthOf(nextMonth).y, monthOf(nextMonth).m)} aria-label="Next month">
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>

        <div ref={grid} role="grid" aria-label={`${MONTHS[shown.m]} ${shown.y}`} onKeyDown={onKey} className="grid grid-cols-7 gap-0.5">
          {WEEKDAYS.map((w) => (
            <span key={w} role="columnheader" aria-hidden className="py-1 text-center text-[11px] font-bold text-muted-2">
              {w}
            </span>
          ))}
          {monthGrid(shown.y, shown.m).map(({ key, inMonth }) => {
            const selected = key === picked;
            const isToday = key === now;
            const allowed = inRange(key, min, max);
            return (
              <button
                key={key}
                type="button"
                role="gridcell"
                data-day={key}
                tabIndex={key === focus ? 0 : -1}
                disabled={!allowed}
                aria-selected={selected}
                aria-current={isToday ? "date" : undefined}
                aria-label={`${dayLabelLong(key)}${isToday ? ", today" : ""}`}
                onClick={() => pick(key)}
                onFocus={() => key !== focus && setFocus(key)}
                className={cn(
                  "relative flex h-9 items-center justify-center rounded-lg text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-coral/60 disabled:pointer-events-none disabled:text-muted-2/40",
                  inMonth ? "font-semibold text-ink" : "text-muted-2",
                  selected ? "bg-brand text-white hover:bg-brand-dark" : "hover:bg-blush",
                  isToday && !selected && "text-brand ring-1 ring-brand/40 ring-inset",
                )}
              >
                {parseDay(key)!.d}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-ink/[0.07] pt-2 text-sm">
          <button type="button" className="rounded-md px-2 py-1 font-bold text-brand hover:bg-blush disabled:pointer-events-none disabled:opacity-40" disabled={!inRange(now, min, max)} onClick={() => pick(now)}>
            Today
          </button>
          {!required && picked && (
            <button type="button" className="rounded-md px-2 py-1 font-semibold text-muted-2 hover:bg-ink/[0.05] hover:text-ink" onClick={() => pick("")}>
              Clear
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
