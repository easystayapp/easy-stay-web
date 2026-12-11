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

/** The team's to-do list, most pressing first. Empty queues fold into one quiet line. */
export function AttentionList({ attention, capped }: { attention: AdminAttention; capped: boolean }) {
  const items = attentionQueue(attention);
  const waiting = items.filter((i) => (i.count ?? 0) > 0);
  const clear = items.filter((i) => i.count === 0);
  const unknown = items.filter((i) => i.count == null);

  return (
    <section aria-labelledby="attention-title" className="mb-6 overflow-hidden rounded-2xl border bg-white">
      <h2 id="attention-title" className="border-b px-5 py-3 text-[15px] font-extrabold">Needs attention</h2>
      {waiting.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted-2">Every queue is clear.</p>
      ) : (
        <ul className="divide-y">
          {waiting.map(({ key, count, urgent }) => {
            const q = QUEUES[key];
            const body = (
              <>
                <span className={`min-w-10 shrink-0 text-right text-3xl font-extrabold tabular-nums ${urgent ? "text-brand" : "text-ink"}`}>
                  {fmtCount(count)}
                  {capped && count === 100 ? "+" : ""}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block font-bold ${urgent ? "text-brand" : "text-ink"}`}>{q.label}</span>
                  <span className="block text-sm text-muted-2">{q.hint}</span>
                </span>
                {q.href && <span className="shrink-0 text-sm font-bold text-brand">Open</span>}
              </>
            );
            const row = `flex items-center gap-4 px-5 py-4 ${urgent ? "bg-blush" : ""}`;
            return (
              <li key={key}>
                {q.href ? (
                  <Link href={q.href} className={`${row} no-underline hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand`}>
                    {body}
                  </Link>
                ) : (
                  <div className={row}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(clear.length > 0 || unknown.length > 0) && (
        <p className="border-t bg-surface-2 px-5 py-3 text-xs text-muted-2">
          {clear.length > 0 && <>Clear: {clear.map((i) => QUEUES[i.key].label.toLowerCase()).join(", ")}.</>}
          {unknown.length > 0 && <> Couldn’t count: {unknown.map((i) => QUEUES[i.key].label.toLowerCase()).join(", ")}.</>}
        </p>
      )}
    </section>
  );
}
