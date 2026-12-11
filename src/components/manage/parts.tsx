"use client";

import { ArrowUpRight, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Pill } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import { DAY_MS, type Tenancy, WHOLE_UNIT, isLinked } from "@/lib/manage/models";
import type { UnitView } from "@/lib/manage/views";
import { useManage, useManageAction } from "./manage-context";
import { dateIN, monthShort, phoneHref } from "./ui";

/** Marks one month's rent paid, or takes that back. Either way the rent history keeps a line. */
export function PaidButton({ t, month, paid = false }: { t: Tenancy; month: string; paid?: boolean }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  return paid ? (
    <Button size="sm" variant="ghost" loading={busy} onClick={() => void run(() => repo.setPaid(t, month, false), `${monthShort(month)} rent of ${t.name} is unpaid again.`)}>
      Undo
    </Button>
  ) : (
    <Button size="sm" variant="soft" loading={busy} onClick={() => void run(() => repo.setPaid(t, month, true), `${monthShort(month)} rent of ${t.name} marked paid.`)}>
      Mark {monthShort(month).split(" ")[0]} paid
    </Button>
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

export interface AttentionTile {
  key: string;
  count: number;
  label: string;
  hint: string;
  href: string;
  urgent?: boolean;
}

/** The owner's to-do list as tiles, in the order given. Empty ones stay out of the way. */
export function AttentionTiles({ tiles }: { tiles: AttentionTile[] }) {
  const waiting = tiles.filter((t) => t.count > 0);
  return (
    <section aria-labelledby="attention-title" className="mb-6">
      <h2 id="attention-title" className="mb-3 text-base font-bold">Needs attention</h2>
      {waiting.length === 0 ? (
        <p className="admin-card flex items-center gap-3 rounded-2xl border-ok/20 bg-ok-bg px-5 py-5 text-sm font-semibold text-ok">
          <CircleCheck className="size-5" aria-hidden />
          Nothing is waiting for you.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {waiting.map(({ key, count, label, hint, href, urgent }) => (
            <li key={key}>
              <Link
                href={href}
                className={`admin-card group relative flex h-full flex-col rounded-2xl p-5 no-underline motion-safe:transition-[transform,box-shadow] motion-safe:duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  urgent ? "border-coral/40 bg-blush" : ""
                }`}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className={`text-[2.125rem] leading-none font-bold tracking-tight tabular-nums ${urgent ? "text-brand" : "text-ink"}`}>{count}</span>
                  <span className="flex size-9 items-center justify-center rounded-full bg-surface text-ink motion-safe:transition-transform motion-safe:duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden>
                    <ArrowUpRight className="size-4" />
                  </span>
                </span>
                <span className={`mt-4 block font-bold ${urgent ? "text-brand-dark" : "text-ink"}`}>{label}</span>
                <span className="mt-0.5 block text-sm text-muted-2">{hint}</span>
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
