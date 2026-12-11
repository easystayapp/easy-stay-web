"use client";

import { MapPin, Phone } from "lucide-react";
import Link from "next/link";
import { EmptyState, ErrorCallout, ListSkeleton, PageHeader, Panel, useAdminGet } from "@/components/admin/ui";
import { OwnerRequestActions } from "@/components/admin/team/owner-request-actions";
import { ago } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminOwnerRequest } from "@/types/api";

function Request({ r, onDone }: { r: AdminOwnerRequest; onDone: () => void }) {
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold">{r.name || "No name given"}</h2>
          <p className="text-sm text-muted-2">
            <Link href={`/users?uid=${encodeURIComponent(r.uid)}`}>{r.accountName && r.accountName !== r.name ? r.accountName : "Open account"}</Link>
            {r.email && <> ({r.email})</>}
          </p>
        </div>
        {r.requestedAt && <span className="text-xs text-muted-2">Asked {ago(r.requestedAt)}</span>}
      </div>
      <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[6rem_1fr]">
        <dt className="text-muted-2">Phone</dt>
        <dd>
          {r.phone ? (
            <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 font-semibold">
              <Phone className="size-3.5" aria-hidden />{formatPhone(r.phone)}
            </a>
          ) : "Not given"}
        </dd>
        <dt className="text-muted-2">Property</dt>
        <dd className="max-w-[65ch]">
          {r.address || "No address given"}
          {r.mapLink && /^https?:\/\//i.test(r.mapLink) && (
            <a href={r.mapLink} target="_blank" rel="noreferrer noopener" className="ml-2 inline-flex items-center gap-1 font-semibold">
              <MapPin className="size-3.5" aria-hidden />Open map<span className="sr-only"> (new tab)</span>
            </a>
          )}
        </dd>
      </dl>
      <div className="mt-4 border-t border-ink/[0.07] pt-4">
        <OwnerRequestActions uid={r.uid} onDone={onDone} />
      </div>
    </Panel>
  );
}

export default function OwnerRequests() {
  const { data, error, loading, reload } = useAdminGet<{ items: AdminOwnerRequest[] }>("/owner-requests");
  return (
    <>
      <PageHeader title="Owner requests" description="People asking to list their property. Call to check they own it, then approve or reject. They hear back within 15 minutes." />
      {error && <ErrorCallout>Couldn’t load owner requests: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="No one is waiting">New requests appear here as soon as someone fills in the owner form in the app.</EmptyState>
      ) : (
        data?.items.map((r) => <Request key={r.uid} r={r} onDone={reload} />)
      )}
    </>
  );
}
