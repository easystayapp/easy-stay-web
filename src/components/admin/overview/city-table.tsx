import { CircleHelp, MapPin } from "lucide-react";
import Link from "@/components/ui/link";
import { CardHead } from "@/components/admin/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AdminOverview } from "@/types/api";
import { fmtCount } from "./format";

type City = AdminOverview["cities"][number];

/** The same status colours as the stat cards, so a colour means one thing across the page. */
const PARTS = [
  { key: "live", label: "Live", color: "var(--color-ok)" },
  { key: "rented", label: "Rented", color: "var(--color-info)" },
  { key: "paused", label: "Paused", color: "var(--color-pause)" },
  { key: "expired", label: "Expired", color: "var(--color-star)" },
] as const;

/**
 * Every city's listings split by status: one bar per city, its length scaled to the
 * city with the most listings, so both the size of each city and its mix read at a glance.
 */
export function CityTable({ cities }: { cities: AdminOverview["cities"] }) {
  const top = Math.max(1, ...cities.map((c) => c.total ?? 0));
  const withListings = cities.filter((c) => (c.total ?? 0) > 0).length;

  return (
    <section className="admin-card rounded-2xl" aria-labelledby="city-title">
      <CardHead
        icon={MapPin}
        title={
          <span className="flex items-center gap-2">
            <span id="city-title">Cities</span>
            {cities.length > 0 && (
              <span className="rounded-full bg-blush px-2 py-0.5 text-xs font-bold tabular-nums text-brand-dark">
                {withListings}/{cities.length}
                <span className="sr-only"> cities have listings</span>
              </span>
            )}
          </span>
        }
        right={
          <span className="flex shrink-0 items-center gap-4">
            <ul className="hidden items-center gap-3 text-xs text-muted-2 sm:flex" aria-label="Bar colours">
              {PARTS.map((p) => (
                <li key={p.key} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
                  {p.label}
                </li>
              ))}
            </ul>
            <Popover>
              <PopoverTrigger
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-blush hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                title="About this card"
              >
                <CircleHelp className="size-4" aria-hidden />
                <span className="sr-only">About this card</span>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 gap-1 p-3.5">
                <p className="font-semibold text-ink">Cities</p>
                <p className="text-muted-2">
                  Every listing in each city, split by status. The longest bar is the city with the most listings. Cities with the most live listings come
                  first. The pill shows how many cities have any listings.
                </p>
              </PopoverContent>
            </Popover>
          </span>
        }
      />
      {cities.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-2">No cities are set up yet.</p>
      ) : (
        <ul className="mx-4 divide-y divide-ink/[0.07]">
          {cities.map((c) => (
            <CityRow key={c.id} c={c} top={top} />
          ))}
        </ul>
      )}
    </section>
  );
}

function CityRow({ c, top }: { c: City; top: number }) {
  const total = c.total ?? 0;
  const parts = PARTS.map((p) => ({ ...p, n: c[p.key] ?? 0 })).filter((p) => p.n > 0);
  const summary = parts.length ? parts.map((p) => `${p.label} ${p.n}`).join(", ") : "No listings";

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 md:grid-cols-[13rem_minmax(0,1fr)_6rem]">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ink/[0.08] bg-surface text-muted-2" aria-hidden>
          <MapPin className="size-4" />
        </span>
        <Link
          href={`/listings?city=${encodeURIComponent(c.name)}`}
          className="truncate text-base font-medium text-ink underline decoration-ink/50 underline-offset-4 hover:decoration-ink"
        >
          {c.label}
        </Link>
      </div>

      {/* The bar: one segment per status with a 2px gap, its length scaled to the busiest city. */}
      <div className="col-span-2 row-start-2 md:col-span-1 md:row-start-1 md:col-start-2">
        <div className="h-2 rounded-full bg-ink/[0.05]">
          {total > 0 && (
            <div className="flex h-2 gap-0.5" style={{ width: `${(total / top) * 100}%` }}>
              {parts.map((p) => (
                <span
                  key={p.key}
                  className="h-2 rounded-full"
                  style={{ background: p.color, flexGrow: p.n, flexBasis: 0, minWidth: 4 }}
                  title={`${p.label}: ${p.n}`}
                />
              ))}
            </div>
          )}
        </div>
        <span className="sr-only">{summary}.</span>
      </div>

      <p className="text-right md:col-start-3 md:row-start-1">
        <span className="block text-base font-bold tabular-nums text-ink">{fmtCount(c.total)}</span>
        <span className="block text-xs text-muted-2">
          <span className="font-semibold tabular-nums text-ink">{fmtCount(c.live)}</span> live
        </span>
      </p>
    </li>
  );
}
