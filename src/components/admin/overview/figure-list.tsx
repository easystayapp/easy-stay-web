import type { LucideIcon } from "lucide-react";
import { CardHead } from "@/components/admin/ui";
import type { Count } from "@/types/api";
import { fmtCount } from "./format";

export interface Figure {
  label: string;
  value: Count;
  hint?: string;
}

/** A titled column of numbers with their labels, for one area of EasyStay. */
export function FigureList({ title, icon, figures }: { title: string; icon?: LucideIcon; figures: Figure[] }) {
  return (
    <section className="admin-card rounded-2xl">
      <CardHead icon={icon} title={title} />
      <dl className="divide-y divide-ink/[0.07] px-4 py-1">
        {figures.map((f) => (
          <div key={f.label} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt className="text-sm">
              <span className="font-medium text-ink">{f.label}</span>
              {f.hint && <span className="block text-xs text-muted-2">{f.hint}</span>}
            </dt>
            <dd className="text-xl font-bold tabular-nums text-ink">{fmtCount(f.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
