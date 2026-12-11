import type { Count } from "@/types/api";
import { fmtCount } from "./format";

export interface Figure {
  label: string;
  value: Count;
  hint?: string;
}

/** A titled column of numbers with their labels, for one area of EasyStay. */
export function FigureList({ title, figures }: { title: string; figures: Figure[] }) {
  return (
    <section className="rounded-2xl border bg-white p-5">
      <h2 className="mb-3 text-[15px] font-extrabold">{title}</h2>
      <dl className="divide-y divide-line">
        {figures.map((f) => (
          <div key={f.label} className="flex items-baseline justify-between gap-4 py-2.5">
            <dt className="text-sm">
              <span className="font-semibold text-ink">{f.label}</span>
              {f.hint && <span className="block text-xs text-muted-2">{f.hint}</span>}
            </dt>
            <dd className="text-xl font-extrabold tabular-nums text-ink">{fmtCount(f.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
