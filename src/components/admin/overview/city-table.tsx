import { MapPin } from "lucide-react";
import { CardHead } from "@/components/admin/ui";
import type { AdminOverview } from "@/types/api";
import { fmtCount } from "./format";

/** Live listings per city, busiest first, with a bar scaled to the busiest city. */
export function CityTable({ cities }: { cities: AdminOverview["cities"] }) {
  const top = Math.max(1, ...cities.map((c) => c.live ?? 0));
  return (
    <section className="admin-card rounded-2xl">
      <CardHead icon={MapPin} title="Live listings by city" />
      <div className="px-4 py-3">
        {cities.length === 0 ? (
          <p className="text-sm text-muted-2">No cities are set up yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="sr-only">
              <tr>
                <th scope="col">City</th>
                <th scope="col">Share</th>
                <th scope="col">Live listings</th>
              </tr>
            </thead>
            <tbody>
              {cities.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="w-32 py-1.5 pr-3 text-left font-medium text-ink">
                    {c.label}
                  </th>
                  <td className="py-1.5" aria-hidden>
                    <div className="h-2 rounded-full bg-ink/[0.06]">
                      {(c.live ?? 0) > 0 && <div className="h-2 rounded-full bg-ok" style={{ width: `${((c.live ?? 0) / top) * 100}%` }} />}
                    </div>
                  </td>
                  <td className="w-14 py-1.5 pl-3 text-right font-semibold tabular-nums text-ink">{fmtCount(c.live)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
