import { ArrowUpRight, CircleCheck } from "lucide-react";
import Link from "next/link";
import { attentionQueue } from "@/lib/domain/overview";
import type { AdminAttention } from "@/types/api";
import { fmtCount } from "./format";

const QUEUES: Record<keyof AdminAttention, { label: string; hint: string; href?: string }> = {
  overdueCases: { label: "Overdue grievances", hint: "Past the 24 hour acknowledgement or 15 day resolution deadline.", href: "/cases?overdue=1" },
  takedownsOpen: { label: "Takedown requests", hint: "Must be actioned within 36 hours of the request.", href: "/cases?kind=takedown" },
  openReports: { label: "Reported listings", hint: "From “Report this listing”. Block the listing or its owner, then close the reports.", href: "/reports" },
  ownerRequests: { label: "Owner requests", hint: "Call the person, then approve or reject them.", href: "/owner-requests" },
  planRequests: { label: "Plan requests", hint: "Activate the plan once the payment arrives.", href: "/plan-requests" },
  pendingVerifications: { label: "Verification queue", hint: "Owner documents uploaded on the website.", href: "/verifications" },
  openCases: { label: "Open grievances", hint: "Reports and grievances filed on the website.", href: "/cases" },
};

/** The team's to-do list, most pressing first, as tiles. Empty queues fold into one quiet line. */
export function AttentionList({ attention, capped }: { attention: AdminAttention; capped: boolean }) {
  const items = attentionQueue(attention);
  const waiting = items.filter((i) => (i.count ?? 0) > 0);
  const clear = items.filter((i) => i.count === 0);
  const unknown = items.filter((i) => i.count == null);

  return (
    <section aria-labelledby="attention-title" className="mb-6">
      <h2 id="attention-title" className="mb-3 text-[15px] font-extrabold">Needs attention</h2>
      {waiting.length === 0 ? (
        <p className="glass flex items-center gap-3 rounded-3xl px-5 py-5 text-sm font-semibold text-ok">
          <CircleCheck className="size-5" aria-hidden />
          Every queue is clear.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {waiting.map(({ key, count, urgent }) => {
            const q = QUEUES[key];
            const tile = `glass group relative flex h-full flex-col rounded-3xl p-5 no-underline ${
              urgent ? "bg-[rgb(255_236_239/0.72)] border-coral/35" : ""
            }`;
            const body = (
              <>
                <span className="flex items-start justify-between gap-3">
                  <span className={`text-[2.75rem] leading-none font-extrabold tracking-tight tabular-nums ${urgent ? "text-brand" : "text-ink"}`}>
                    {fmtCount(count)}
                    {capped && count === 100 ? "+" : ""}
                  </span>
                  {q.href && (
                    <span className="flex size-9 items-center justify-center rounded-full bg-white/70 text-ink shadow-[inset_0_1px_0_rgb(255_255_255)] motion-safe:transition-transform motion-safe:duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden>
                      <ArrowUpRight className="size-4" />
                    </span>
                  )}
                </span>
                <span className={`mt-4 block font-bold ${urgent ? "text-brand-dark" : "text-ink"}`}>{q.label}</span>
                <span className="mt-0.5 block text-sm text-muted-2">{q.hint}</span>
              </>
            );
            return (
              <li key={key}>
                {q.href ? (
                  <Link href={q.href} className={`${tile} motion-safe:transition-[transform,box-shadow] motion-safe:duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}>
                    {body}
                  </Link>
                ) : (
                  <div className={tile}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(clear.length > 0 || unknown.length > 0) && (
        <p className="mt-3 px-1 text-xs text-muted-2">
          {clear.length > 0 && (
            <>
              <CircleCheck className="mr-1.5 inline size-3.5 -translate-y-px align-middle text-ok" aria-hidden />
              Clear: {clear.map((i) => QUEUES[i.key].label.toLowerCase()).join(", ")}.
            </>
          )}
          {unknown.length > 0 && <> Couldn’t count: {unknown.map((i) => QUEUES[i.key].label.toLowerCase()).join(", ")}.</>}
        </p>
      )}
    </section>
  );
}
