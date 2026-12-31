"use client";

import { SuperDelete } from "@/components/admin/team/super-delete";
import { MapPin, Phone, UserRoundPlus } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { EmptyState, ErrorCallout, Flash, ListSkeleton, PageHeader, Panel, useAdminGet } from "@/components/admin/ui";
import { OwnerRequestActions } from "@/components/admin/team/owner-request-actions";
import { ago } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminOwnerRequest } from "@/types/api";

function Request({ r, onDone }: { r: AdminOwnerRequest; onDone: (what: string) => void }) {
  const who = r.name || r.accountName || "this person";
  return (
    <Panel
      icon={UserRoundPlus}
      title={r.name || "No name given"}
      right={r.requestedAt && <span className="shrink-0 text-xs text-muted-2">Asked {ago(r.requestedAt)}</span>}
    >
      <p className="text-sm text-muted-2">
        <Link href={`/users?uid=${encodeURIComponent(r.uid)}&from=owner-requests`}>{r.accountName && r.accountName !== r.name ? r.accountName : "Open account"}</Link>
        {r.email && <> ({r.email})</>}
      </p>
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
        <OwnerRequestActions uid={r.uid} onDone={(decision) =>
            onDone(
              decision === "approve"
                ? `Approved ${who}. They are told within 15 minutes.`
                : decision === "stop"
                  ? `Stopped ${who} asking. They can’t ask to be an owner again until you let them.`
                  : decision === "allow"
                    ? `${who} can ask again.`
                    : `Rejected ${who}. They are told within 15 minutes.`,
            )
          } />
      </div>
      <SuperDelete path={`/owner-requests/${encodeURIComponent(r.uid)}`} what="this request" onDone={() => onDone(`Deleted the request from ${who}.`)} />
    </Panel>
  );
}

export default function OwnerRequests() {
  const { data, error, loading, reload } = useAdminGet<{ items: AdminOwnerRequest[] }>("/owner-requests");
  const [flash, setFlash] = useState<string | null>(null);
  const done = (what: string) => {
    setFlash(what);
    void reload();
  };
  return (
    <>
      <PageHeader title="Owner requests" description="People asking to list. Call to confirm, then approve or reject." />
      <Flash>{flash}</Flash>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load owner requests: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="No one is waiting">New requests appear here as soon as someone fills in the owner form in the app.</EmptyState>
      ) : (
        data?.items.map((r) => <Request key={r.uid} r={r} onDone={done} />)
      )}
    </>
  );
}
