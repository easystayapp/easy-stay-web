"use client";

import { CircleCheck, CircleHelp, CircleX, MapPin, Phone, UserRoundPlus } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { type Decision, OwnerRequestActions } from "@/components/admin/team/owner-request-actions";
import { CardHead, useAdminGet } from "@/components/admin/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { ago } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminOwnerRequest } from "@/types/api";

const SHOWN = 5;

/**
 * The people waiting to become owners, oldest first, with Approve and Reject right
 * in the row. A decided row stays put with its outcome until the next visit, so the
 * list never jumps under the cursor.
 */
export function OwnerRequestQueue() {
  const { data, error, loading } = useAdminGet<{ items: AdminOwnerRequest[] }>("/owner-requests");
  return <OwnerRequestCard data={data} error={error} loading={loading} />;
}

/** The card itself, given what the request list returned. */
export function OwnerRequestCard({ data, error, loading }: { data: { items: AdminOwnerRequest[] } | null; error: string | null; loading: boolean }) {
  const [decided, setDecided] = useState<Record<string, Decision>>({});

  // The page lists newest first; the queue answers whoever has waited longest.
  const items = [...(data?.items ?? [])].sort((a, b) => (a.requestedAt ?? 0) - (b.requestedAt ?? 0));
  const waiting = items.filter((r) => !decided[r.uid]).length;
  const shown = items.slice(0, SHOWN);

  return (
    <section className="admin-card rounded-2xl" aria-labelledby="owner-queue-title">
      <CardHead
        icon={UserRoundPlus}
        title={
          <span className="flex items-center gap-2">
            <span id="owner-queue-title">Owner requests</span>
            {data && waiting > 0 && (
              <span className="rounded-full bg-blush px-2 py-0.5 text-xs font-bold tabular-nums text-brand-dark">
                {waiting}
                <span className="sr-only"> waiting</span>
              </span>
            )}
          </span>
        }
        right={
          <Popover>
            <PopoverTrigger
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-blush hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              title="How to handle owner requests"
            >
              <CircleHelp className="size-4" aria-hidden />
              <span className="sr-only">How to handle owner requests</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 gap-1 p-3.5">
              <p className="font-semibold text-ink">Owner requests</p>
              <p className="text-muted-2">Call to check they own the property, then approve or reject. They hear back within 15 minutes.</p>
            </PopoverContent>
          </Popover>
        }
      />

      {error ? (
        <p role="alert" className="px-4 py-4 text-sm font-semibold text-brand-dark">
          Couldn’t load the requests: {error}
        </p>
      ) : loading && !data ? (
        <div aria-busy className="space-y-3 p-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 rounded-xl bg-surface" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-2">No one is waiting any more.</p>
      ) : (
        <ul className="mx-4 divide-y divide-ink/[0.07]">
          {shown.map((r) => (
            <OwnerRequestRow key={r.uid} r={r} decided={decided[r.uid]} onDone={(d) => setDecided((m) => ({ ...m, [r.uid]: d }))} />
          ))}
        </ul>
      )}

      {items.length > SHOWN && (
        <div className="border-t border-ink/[0.07] px-4 py-3 text-sm">
          <Link href="/owner-requests" className="font-semibold">
            See all {items.length} requests
          </Link>
        </div>
      )}
    </section>
  );
}

function OwnerRequestRow({ r, decided, onDone }: { r: AdminOwnerRequest; decided?: Decision; onDone: (d: Decision) => void }) {
  const name = r.name || r.accountName || "No name given";
  return (
    <li className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:gap-6">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <span
          className="flex size-12 shrink-0 items-center md:size-16 justify-center overflow-hidden rounded-xl border border-ink/[0.08] bg-surface"
          aria-hidden
        >
          {r.photoUrl ? (
            // A Google or Apple profile photo: next/image would need every such host allowed.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={r.photoUrl} alt="" width={64} height={64} referrerPolicy="no-referrer" className="size-full object-cover" />
          ) : (
            <span className="text-lg font-bold text-brand-dark md:text-xl">{name.trim().charAt(0).toUpperCase() || "?"}</span>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <Link
            href={`/users?uid=${encodeURIComponent(r.uid)}`}
            className="block truncate text-base font-medium text-ink underline decoration-ink/50 underline-offset-4 hover:decoration-ink"
          >
            {name}
          </Link>
          <p className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-2 md:flex-nowrap">
            {r.phone ? (
              <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex shrink-0 items-center gap-1.5 font-semibold">
                <Phone className="size-3.5" aria-hidden />
                {formatPhone(r.phone)}
              </a>
            ) : (
              <span className="shrink-0">No phone given</span>
            )}
            {r.requestedAt && <span className="shrink-0">Asked {ago(r.requestedAt)}</span>}
            <span className="inline-flex min-w-0 basis-full items-center gap-1.5 md:basis-auto">
              <MapPin className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate" title={r.address || undefined}>
                {r.address || "No address given"}
              </span>
              {r.mapLink && /^https?:\/\//i.test(r.mapLink) && (
                <a href={r.mapLink} target="_blank" rel="noreferrer noopener" className="shrink-0 font-semibold">
                  Map<span className="sr-only"> (new tab)</span>
                </a>
              )}
            </span>
          </p>
        </div>
      </div>

      <div className="md:w-64 md:shrink-0">
        {decided ? (
          <p role="status" className={`flex items-center gap-1.5 text-sm font-semibold md:justify-end ${decided === "approve" ? "text-ok" : "text-muted-2"}`}>
            {decided === "approve" ? <CircleCheck className="size-4 shrink-0" aria-hidden /> : <CircleX className="size-4 shrink-0" aria-hidden />}
            {decided === "approve" ? "Approved. They’re told within 15 minutes." : decided === "stop" ? "Stopped. They can’t ask again." : "Rejected. They see your reason."}
          </p>
        ) : (
          <OwnerRequestActions uid={r.uid} align="end" onDone={onDone} />
        )}
      </div>
    </li>
  );
}
