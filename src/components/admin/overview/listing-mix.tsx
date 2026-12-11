import { Building2 } from "lucide-react";
import { CardHead } from "@/components/admin/ui";
import type { AdminOverview } from "@/types/api";
import { fmtCount } from "./format";

const PARTS = [
  { key: "live", label: "Live", swatch: "bg-ok" },
  { key: "rented", label: "Rented", swatch: "bg-info" },
  { key: "paused", label: "Paused", swatch: "bg-pause" },
  { key: "expired", label: "Expired", swatch: "bg-star" },
] as const;

/** Every listing on EasyStay split by status, as one bar with a legend. */
export function ListingMix({ listings }: { listings: AdminOverview["listings"] }) {
  const total = PARTS.reduce((n, p) => n + (listings[p.key] ?? 0), 0);
  return (
    <section className="admin-card rounded-2xl">
      <CardHead
        icon={Building2}
        title="Listings"
        right={
          <p className="text-sm text-muted-2">
            <span className="font-semibold text-ink tabular-nums">{fmtCount(listings.posted7d)}</span> posted or reposted this week
          </p>
        }
      />
      <div className="px-4 pt-3 pb-4">
        <p className="text-[1.625rem] leading-tight font-bold tracking-tight tabular-nums text-ink">{fmtCount(listings.live)}</p>
        <p className="mb-4 text-sm text-muted-2">live in search right now, out of {fmtCount(total)} listings</p>
        {total > 0 && (
          <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-ink/[0.06]" aria-hidden>
            {PARTS.map((p) => {
              const n = listings[p.key] ?? 0;
              return n > 0 ? <div key={p.key} className={p.swatch} style={{ width: `${(n / total) * 100}%` }} /> : null;
            })}
          </div>
        )}
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {PARTS.map((p) => (
            <li key={p.key} className="flex items-center gap-1.5">
              <span className={`size-2.5 rounded-full ${p.swatch}`} aria-hidden />
              <span className="text-muted-2">{p.label}</span>
              <span className="font-semibold tabular-nums text-ink">{fmtCount(listings[p.key])}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 border-t border-ink/[0.07] pt-3 text-xs text-muted-2">
          <span className="font-bold text-ink tabular-nums">{fmtCount(listings.blocked)}</span> blocked by EasyStay. Listings past their 15 days move to expired
          each morning.
        </p>
      </div>
    </section>
  );
}
