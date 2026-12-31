import { ArrowUpRight, CircleCheck } from "lucide-react";
import Link from "@/components/ui/link";
import { attentionQueue } from "@/lib/domain/overview";
import type { AdminAttention } from "@/types/api";
import { fmtCount } from "./format";
import { OwnerRequestQueue } from "./owner-request-queue";

const QUEUES: Record<keyof AdminAttention, { label: string; hint: string; href?: string }> = {
  overdueCases: { label: "Overdue grievances", hint: "Past the 24 hour acknowledgement or 15 day resolution deadline.", href: "/cases?overdue=1" },
  takedownsOpen: { label: "Takedown requests", hint: "Must be actioned within 36 hours of the request.", href: "/cases?kind=takedown" },
  openReports: { label: "Reported listings", hint: "From “Report this listing”. Block the listing or its owner, then close the reports.", href: "/reports" },
  ownerRequests: { label: "Owner requests", hint: "Call the person, then approve or reject them.", href: "/owner-requests" },
  planRequests: { label: "Plan requests", hint: "Activate the plan once the payment arrives.", href: "/plan-requests" },
  pendingVerifications: { label: "Verification queue", hint: "Owner documents uploaded on the website.", href: "/verifications" },
  openCases: { label: "Open grievances", hint: "Reports and grievances filed on the website.", href: "/cases" },
};

/**
 * The team's to-do list, most pressing first, as tiles. Owner requests are decided
 * right here, so they show as a list of people with Approve and Reject instead of
 * a tile. Empty queues stay out of the way.
 */
export function AttentionList({ attention, capped }: { attention: AdminAttention; capped: boolean }) {
  const items = attentionQueue(attention);
  const waiting = items.filter((i) => (i.count ?? 0) > 0);
  const owners = waiting.some((i) => i.key === "ownerRequests");
  const tiles = waiting.filter((i) => i.key !== "ownerRequests");
  const unknown = items.filter((i) => i.count == null);

  return (
    <section aria-labelledby="attention-title" className="mb-6">
      <h2 id="attention-title" className="mb-3 text-base font-bold">
        Needs attention
      </h2>
      {waiting.length === 0 ? (
        <p className="admin-card flex items-center gap-3 rounded-2xl border-ok/20 bg-ok-bg px-5 py-5 text-sm font-semibold text-ok">
          <CircleCheck className="size-5" aria-hidden />
          Every queue is clear.
        </p>
      ) : (
        <div className="space-y-3">
          {tiles.length > 0 && (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {tiles.map(({ key, count, urgent }) => {
                const q = QUEUES[key];
                const tile = `admin-card group relative flex h-full flex-col rounded-2xl p-5 no-underline ${urgent ? "bg-blush border-coral/40" : ""}`;
                const body = (
                  <>
                    <span className="flex items-start justify-between gap-3">
                      <span className={`text-[2.125rem] leading-none font-bold tracking-tight tabular-nums ${urgent ? "text-brand" : "text-ink"}`}>
                        {fmtCount(count)}
                        {capped && count === 100 ? "+" : ""}
                      </span>
                      {q.href && (
                        <span
                          className="flex size-9 items-center justify-center rounded-full bg-surface text-ink motion-safe:transition-transform motion-safe:duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                          aria-hidden
                        >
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
                      <Link
                        href={q.href}
                        className={`${tile} motion-safe:transition-[transform,box-shadow] motion-safe:duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
                      >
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
          {owners && <OwnerRequestQueue />}
        </div>
      )}
      {/* Empty queues say nothing; only a queue that couldn't be counted is worth a line. */}
      {unknown.length > 0 && (
        <p className="mt-3 px-1 text-xs text-muted-2">Couldn’t count: {unknown.map((i) => QUEUES[i.key].label.toLowerCase()).join(", ")}.</p>
      )}
    </section>
  );
}
