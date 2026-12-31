"use client";

import { ChevronRight, CircleCheck, ListTodo } from "lucide-react";
import Link from "@/components/ui/link";
import { useEffect, useState } from "react";
import { CardHead, Pill } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import { DAY_MS, type Tenancy, WHOLE_UNIT, electricityNotCollected, isLinked } from "@/lib/manage/models";
import type { UnitView } from "@/lib/manage/views";
import { useManage, useManageAction } from "./manage-context";
import { dateIN, monthShort, phoneHref, rupees } from "./ui";

/**
 * Marks one month's rent paid, or takes that back. Either way the rent history keeps a line.
 * Undo takes two clicks (the second within five seconds): it makes a paid month owed again and the
 * tenant is reminded for it, so a slip of the finger shouldn't do it.
 * `size="xs"` is for a table row; a list on a phone keeps the taller button.
 */
export function PaidButton({ t, month, paid = false, size = "sm" }: { t: Tenancy; month: string; paid?: boolean; size?: "sm" | "xs" }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);
  if (paid && armed) {
    return (
      <span className="inline-flex items-center gap-1">
        <Button
          size={size}
          className="bg-destructive text-white hover:bg-destructive/90 hover:text-white"
          autoFocus
          onClick={() => {
            setArmed(false);
            void run(() => repo.setPaid(t, month, false), `${monthShort(month)} rent of ${t.name} is unpaid again.`);
          }}
        >
          Mark unpaid
        </Button>
        <Button size={size} variant="ghost" onClick={() => setArmed(false)}>
          Keep
        </Button>
      </span>
    );
  }
  return paid ? (
    <Button size={size} variant={size === "xs" ? "neutral" : "ghost"} loading={busy} onClick={() => setArmed(true)}>
      Undo
    </Button>
  ) : (
    <Button size={size} variant="soft" loading={busy} onClick={() => void run(() => repo.setPaid(t, month, true), `${monthShort(month)} rent of ${t.name} marked paid.`)}>
      Mark {monthShort(month).split(" ")[0]} paid
    </Button>
  );
}

/**
 * For a month already marked paid whose electricity share was added afterwards: says so, and lets
 * the owner record that the share has been collected too. Nothing when there is none.
 */
export function ElectricityOwed({ t, month, size = "sm" }: { t: Tenancy; month: string; size?: "sm" | "xs" }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const owed = electricityNotCollected(t, month);
  if (owed <= 0) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-star/15 px-2 py-0.5 text-xs font-semibold text-[#92400e]">{rupees(owed)} electricity not collected</span>
      <Button size={size} variant="soft" loading={busy} onClick={() => void run(() => repo.collectElectricity(t, month), `${rupees(owed)} electricity for ${monthShort(month)} from ${t.name} marked collected.`)}>
        Mark collected
      </Button>
    </span>
  );
}

/** A tenant's name over their number, which dials on tap. */
export const TenantCell = ({ t }: { t: Tenancy }) => (
  <>
    <Link href={`/manage/tenants/${t.id}`} className="block font-bold text-ink hover:text-brand-dark">{t.name || "No name"}</Link>
    {t.phone ? (
      <a href={phoneHref(t.phone)} className="text-xs font-semibold whitespace-nowrap">{formatPhone(t.phone)}</a>
    ) : (
      <span className="text-xs text-muted-2">No phone</span>
    )}
  </>
);

/** Leaving on a date (and whether the owner has agreed), and whether the tenant uses the app. */
export function StayPills({ t, now }: { t: Tenancy; now: number }) {
  const n = t.notice;
  return (
    <>
      {n && <Pill tone={n.date + DAY_MS <= now ? "red" : "amber"}>{n.date + DAY_MS <= now ? "Was leaving" : "Leaving"} {dateIN(n.date)}{n.confirmed ? "" : " · confirm?"}</Pill>}
      {isLinked(t) && <Pill tone="blue">On the app</Pill>}
    </>
  );
}

const CHIP = {
  occupied: "bg-ok-bg text-ok",
  toLet: "bg-info-bg text-info",
  vacant: "bg-ink/[0.06] text-muted-2",
} as const;
const CHIP_WORD = { occupied: "occupied", toLet: "To-Let online", vacant: "vacant" } as const;

/** One small square per bed (A, B, C…), coloured by its status; a flat or private room shows one wide chip. */
export const BedChips = ({ u }: { u: UnitView }) => (
  <span className="flex flex-wrap gap-1">
    {u.spaces.map((s) => {
      const text = s.key === WHOLE_UNIT ? (s.status === "occupied" ? "Occupied" : s.status === "toLet" ? "To-Let" : "Vacant") : s.key;
      const about = `${s.name}: ${CHIP_WORD[s.status]}${s.tenancy ? `, ${s.tenancy.name}` : ""}`;
      return (
        <span key={s.key} title={about} className={`flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-[11px] font-bold ${CHIP[s.status]}`}>
          <span aria-hidden>{text}</span>
          <span className="sr-only">{about}</span>
        </span>
      );
    })}
  </span>
);

/** How full a property is, as a thin bar with the count beside it. */
export const Occupancy = ({ occupied, spaces }: { occupied: number; spaces: number }) => (
  <span className="flex items-center gap-2">
    <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-ink/[0.08]" aria-hidden>
      <span className="block h-full rounded-full bg-ok" style={{ width: `${spaces ? Math.round((occupied / spaces) * 100) : 0}%` }} />
    </span>
    <span className="text-xs whitespace-nowrap tabular-nums text-muted-2">
      <span className="font-semibold text-ink">{occupied}</span> of {spaces}
    </span>
  </span>
);

export interface AttentionItem {
  key: string;
  count: number;
  label: string;
  hint: string;
  href: string;
  urgent?: boolean;
}

/** The owner's to-do list, in the order given. Things with nothing waiting stay out of it. */
export function AttentionList({ items, className = "" }: { items: AttentionItem[]; className?: string }) {
  const waiting = items.filter((t) => t.count > 0);
  return (
    <section aria-labelledby="attention-title" className={`admin-card overflow-hidden rounded-2xl ${className}`}>
      <CardHead title={<span id="attention-title">Needs attention</span>} icon={ListTodo} />
      {waiting.length === 0 ? (
        <p className="flex items-center gap-3 px-5 py-6 text-sm font-semibold text-ok">
          <CircleCheck className="size-5 shrink-0" aria-hidden />
          Nothing is waiting for you.
        </p>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {waiting.map(({ key, count, label, hint, href, urgent }) => (
            <li key={key}>
              <Link
                href={href}
                className="group flex items-center gap-3.5 px-4 py-3 text-ink no-underline hover:bg-white/50 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand"
              >
                <span className={`flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl px-2 text-lg font-bold tabular-nums ${urgent ? "bg-blush-2 text-brand-dark" : "bg-ink/[0.06] text-ink"}`}>
                  {count}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{label}</span>
                  <span className="block text-[13px] text-muted-2">{hint}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-2 group-hover:translate-x-0.5 group-hover:text-brand motion-safe:transition-transform motion-safe:duration-200" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * A filter that can start from the address (?view=due), so an overview tile opens the list
 * already narrowed. Manage pages only render in the browser, after sign-in.
 */
export function useView<T extends string>(allowed: readonly T[], fallback: T, key = "view") {
  return useState<T>(() => {
    const v = new URLSearchParams(window.location.search).get(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  });
}

/**
 * useManageAction for a place with several buttons: `doing` names the action that is running, so
 * only its button spins. Give each button `loading={doing === key}` and `disabled={busy}`.
 */
export function useNamedAction<K extends string = string>() {
  const { busy, run } = useManageAction();
  const [doing, setDoing] = useState<K | null>(null);
  const start = async (key: K, fn: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setDoing(key);
    try {
      return await run(fn, done);
    } finally {
      setDoing(null);
    }
  };
  return { busy, doing, run: start };
}
