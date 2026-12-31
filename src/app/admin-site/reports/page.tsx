"use client";

import { SuperDelete } from "@/components/admin/team/super-delete";
import { Flag } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { BlockListing } from "@/components/admin/team/block-listing";
import { LISTING_STATUS, REPORT_REASON } from "@/components/admin/team/labels";
import { adminFetch, ago } from "@/lib/client/admin-api";
import type { AdminReportGroup } from "@/types/api";

function Group({ g, onDone }: { g: AdminReportGroup; onDone: () => void }) {
  const [note, setNote] = useState("");
  const close = useAction();
  const l = g.listing;
  return (
    <Panel
      icon={Flag}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {l ? <Link href={`/listings?id=${encodeURIComponent(g.propertyId)}`} className="text-ink">{l.name}</Link> : <span className="text-muted-2">A listing that has been deleted</span>}
          <Pill tone={g.count > 1 ? "red" : "amber"}>{g.count} {g.count === 1 ? "report" : "reports"}</Pill>
          {l?.adminBlocked && <Pill tone="red">Blocked</Pill>}
        </span>
      }
      right={<span className="shrink-0 text-xs text-muted-2">Latest {ago(g.latestAt)}</span>}
    >
      {l && (
        <p className="text-sm text-muted-2">
          {[l.locality, l.city].filter(Boolean).join(", ")}, {LISTING_STATUS[l.status] ?? l.status}. Owner{" "}
          <Link href={`/users?uid=${encodeURIComponent(l.ownerId)}`}>profile</Link>
        </p>
      )}

      <ul className={`${l ? "mt-3 " : ""}divide-y divide-ink/[0.07] rounded-xl admin-well`}>
        {g.reports.map((r) => (
          <li key={r.id} className="px-4 py-2.5 text-sm">
            <span className="font-bold">{REPORT_REASON[r.reason] ?? r.reason}</span>
            <span className="ml-2 text-xs text-muted-2">{ago(r.createdAt)}</span>
            {r.text && <p className="mt-0.5 max-w-[70ch] text-ink">{r.text}</p>}
          </li>
        ))}
      </ul>

      <div className="mt-4 grid gap-5 border-t border-ink/[0.07] pt-4 lg:grid-cols-2">
        <section aria-label="Block the listing">
          {l ? <BlockListing id={g.propertyId} blocked={l.adminBlocked} reason={l.adminBlockReason} onDone={onDone} /> : <p className="text-sm text-muted-2">The listing no longer exists. Close the reports.</p>}
          {l && <p className="mt-3 text-xs text-muted-2">To stop the owner listing anything, block them from their <Link href={`/users?uid=${encodeURIComponent(l.ownerId)}`}>profile</Link>.</p>}
        </section>
        <section aria-label="Close the reports">
          <Field label="Note for the team" hint="Optional. Saved on the reports and in the audit log.">
            <input className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
          <Button className="mt-2" size="sm" variant="neutral" disabled={close.busy} onClick={() => close.run(async () => { await adminFetch(`/reports/${encodeURIComponent(g.propertyId)}/close`, { method: "POST", body: { note } }); onDone(); }, "Closed.")}>
            Close {g.count === 1 ? "report" : `all ${g.count} reports`}
          </Button>
          <Note error={close.error} done={close.done} />
        </section>
      </div>
      <p className="mt-3 text-xs text-muted-2">Listing <CopyId id={g.propertyId} /></p>
      <SuperDelete path={`/reports/${encodeURIComponent(g.propertyId)}`} what={g.count === 1 ? "this report" : "these reports"} onDone={onDone} />
    </Panel>
  );
}

export default function Reports() {
  const { data, error, loading, reload } = useAdminGet<{ items: AdminReportGroup[] }>("/reports");
  return (
    <>
      <PageHeader title="Reported listings" description="Listings people reported. Owners never see who reported them." />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load reports: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="No open reports">Reports appear here when someone taps Report this listing.</EmptyState>
      ) : (
        data?.items.map((g) => <Group key={g.propertyId} g={g} onDone={reload} />)
      )}
    </>
  );
}
