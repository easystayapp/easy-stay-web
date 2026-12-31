import { ArrowUpRight, BedDouble, Building2, UserRoundCheck, UsersRound, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { CardHead } from "@/components/admin/ui";
import type { AdminOverview } from "@/types/api";
import { fmtCount } from "./format";

type Count = AdminOverview["people"]["users"];
export type Slice = { label: string; value: Count; color: string };
export type Stat = { href: string; label: string; icon: LucideIcon; total: Count; slices: Slice[]; format?: (n: Count) => string };

const sum = (a: Count, b: Count): Count => (a == null || b == null ? null : a + b);
const less = (a: Count, b: Count): Count => (a == null || b == null ? null : Math.max(0, a - b));

/* Status colours match the listing mix and the stay charts, so a colour means the same thing everywhere. */
const C = {
  live: "var(--color-ok)",
  rented: "var(--color-info)",
  paused: "var(--color-pause)",
  expired: "var(--color-star)",
  blocked: "var(--color-brand)",
  current: "#6d3fc0",
  movedOut: "#0284c7",
  quiet: "var(--color-line-2)",
};

/** The four all-time totals, each split into its parts, and each opening the page that lists them. */
export function StatCards({ data }: { data: AdminOverview }) {
  const { listings, people, stays } = data;
  const days = data.days ?? 7;
  const stats: Stat[] = [
    {
      href: "/listings",
      label: "Listings",
      icon: Building2,
      total: listings.total,
      slices: [
        { label: "Live", value: listings.live, color: C.live },
        { label: "Rented", value: listings.rented, color: C.rented },
        { label: "Paused", value: listings.paused, color: C.paused },
        { label: "Expired", value: listings.expired, color: C.expired },
      ],
    },
    {
      href: "/owners",
      label: "Owners",
      icon: UserRoundCheck,
      // Blocked owners were approved once, so they count towards the total.
      total: sum(people.owners, people.blocked),
      slices: [
        { label: "Approved", value: people.owners, color: C.live },
        { label: "Blocked", value: people.blocked, color: C.blocked },
      ],
    },
    {
      href: "/tenants",
      label: "Stays",
      icon: BedDouble,
      total: stays.total,
      slices: [
        { label: "Current", value: stays.current, color: C.current },
        { label: "Moved out", value: less(stays.total, stays.current), color: C.movedOut },
      ],
    },
    {
      href: "/users",
      label: "Accounts",
      icon: UsersRound,
      total: people.users,
      slices: [
        // Active: signed in during the overview's period (7, 28 or 90 days).
        { label: `Active ${days}d`, value: people.signedInInRange, color: C.rented },
        { label: "Inactive", value: less(people.users, people.signedInInRange), color: C.quiet },
      ],
    },
  ];

  return <StatGrid stats={stats} />;
}

/**
 * Gauge cards in a row: a total split into its parts, each card opening the page behind it.
 * With `compactWhenNarrow` the row goes by the room it actually has (the page minus its sidebar):
 * four small tiles on a phone or a narrow column, gauge cards two across beyond that, and four across
 * only from 64rem, where each card has room for its labels without cutting them short.
 */
export function StatGrid({ stats, compactWhenNarrow = false }: { stats: Stat[]; compactWhenNarrow?: boolean }) {
  if (!compactWhenNarrow) return <StatCardList stats={stats} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4" />;
  return (
    <div className="@container">
      <StatTiles stats={stats} />
      <StatCardList stats={stats} className="hidden @xl:grid @xl:grid-cols-2 @5xl:grid-cols-4" />
    </div>
  );
}

/** The same totals small enough for all four to fit one phone screen: the split is a bar, with the first part spelled out. Sits in StatGrid's container. */
function StatTiles({ stats }: { stats: Stat[] }) {
  return (
    <ul className="mb-5 grid grid-cols-2 gap-2.5 @xl:hidden">
      {stats.map(({ href, label, icon: Icon, total, slices, format: fmt = fmtCount }) => {
        const shown = slices.filter((s) => (s.value ?? 0) > 0);
        const lead = slices[0];
        return (
          <li key={href}>
            <Link href={href} className="admin-card flex h-full flex-col rounded-2xl px-3.5 py-3 text-ink no-underline hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-2">
                <Icon className="size-3.5 shrink-0 text-brand" aria-hidden />
                <span className="truncate">{label}</span>
              </span>
              <span className="mt-1 text-[1.375rem] leading-tight font-bold tracking-tight tabular-nums">{fmt(total)}</span>
              <span className="mt-2 flex h-1.5 gap-0.5" aria-hidden>
                {shown.length === 0 && <span className="flex-1 rounded-full bg-ink/[0.08]" />}
                {shown.map((s) => (
                  <span key={s.label} className="min-w-1.5 rounded-full" style={{ flexGrow: s.value ?? 0, flexBasis: 0, background: s.color }} />
                ))}
              </span>
              {lead && (
                <span className="mt-1.5 truncate text-xs text-muted-2">
                  <span className="font-semibold text-ink">{fmt(lead.value)}</span> {lead.label.toLowerCase()}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function StatCardList({ stats, className }: { stats: Stat[]; className: string }) {
  return (
    <ul className={`mb-6 gap-3 ${className}`}>
      {stats.map(({ href, label, icon, total, slices, format: fmt = fmtCount }) => (
        <li key={href}>
          <Link
            href={href}
            className="group admin-card flex h-full flex-col rounded-2xl text-ink no-underline hover:border-blush-line hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <CardHead as="h3" icon={icon} title={label} right={<ArrowUpRight className="size-4 text-muted-2 group-hover:text-brand" aria-hidden />} />
            <span className="@container flex flex-1 items-center gap-3 px-4 py-3">
              <Gauge total={total} slices={slices} format={fmt} />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="sr-only">Total {fmt(total)}.</span>
                {slices.map((s) => (
                  <span key={s.label} className="flex items-center gap-2 text-xs">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-muted-2">{s.label}</span>
                    <span className="font-semibold tabular-nums text-ink">{fmt(s.value)}</span>
                    <span className="hidden w-10 shrink-0 rounded-md bg-ink/[0.05] py-px text-center text-[11px] tabular-nums text-muted-2 @[15rem]:inline-block">{share(s.value, total)}</span>
                  </span>
                ))}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** "60%" of the total, or "—" when either count is missing or there's nothing yet. */
function share(value: Count, total: Count) {
  if (value == null || !total) return "—";
  return `${Math.round((value / total) * 100)}%`;
}

const W = 104;
const STROKE = 10;
const R = (W - STROKE) / 2;
const CX = W / 2;
const CY = R + STROKE / 2;
/** Room between slices: the round caps reach STROKE/2 past each end, plus a 3px gap. */
const GAP = (STROKE + 3) / R;

const point = (a: number) => `${(CX + R * Math.cos(a)).toFixed(2)} ${(CY + R * Math.sin(a)).toFixed(2)}`;
/** An arc over the top of the circle, from angle a to b (π is the left end, 2π the right). */
const arc = (a: number, b: number) => `M ${point(a)} A ${R} ${R} 0 0 1 ${point(b)}`;

/** A half ring split by share, with the total in the middle, kept small so the card stays short. */
function Gauge({ total, slices, format: fmt = fmtCount }: { total: Count; slices: Slice[]; format?: (n: Count) => string }) {
  const shown = slices.filter((s) => (s.value ?? 0) > 0);
  const sumShown = shown.reduce((n, s) => n + (s.value ?? 0), 0);
  const spans = shown.map((s) => ((s.value ?? 0) / sumShown) * Math.PI);
  const pad = shown.length > 1 ? GAP / 2 : 0;
  const arcs = shown.map((s, i) => {
    const start = Math.PI + spans.slice(0, i).reduce((n, x) => n + x, 0);
    const a = start + pad;
    const b = start + spans[i] - pad;
    return { key: s.label, color: s.color, d: arc(a, Math.max(a + 0.001, b)) };
  });

  return (
    <span className="relative block w-[84px] shrink-0 @[15rem]:w-[94px]" aria-hidden>
      <svg viewBox={`0 0 ${W} ${CY + STROKE / 2}`} className="block h-auto w-full overflow-visible">
        <path d={arc(Math.PI, 2 * Math.PI)} fill="none" stroke="rgb(30 27 31 / 0.06)" strokeWidth={STROKE} strokeLinecap="round" />
        {arcs.map((p) => (
          <path key={p.key} d={p.d} fill="none" stroke={p.color} strokeWidth={STROKE} strokeLinecap="round" />
        ))}
      </svg>
      <span className="absolute inset-x-0 bottom-0 text-center leading-none">
        <span className="block text-[10px] text-muted-2">Total</span>
        <span className="mt-0.5 block text-[1.0625rem] font-bold tracking-tight tabular-nums text-ink @[15rem]:text-[1.25rem]">{fmt(total)}</span>
      </span>
    </span>
  );
}
