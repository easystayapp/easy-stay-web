"use client";

import { SuperDelete } from "@/components/admin/team/super-delete";
import { ExternalLink, FileText, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { adminFetch, ago } from "@/lib/client/admin-api";
import type { Verification } from "@/lib/domain/ops";
import { DatePicker } from "@/components/ui/date-picker";

const LABEL: Record<string, string> = { kyc: "Owner identity", noc_fire: "Fire NOC", noc_structural: "Structural NOC", noc_electrical: "Electrical NOC", photos: "Listing photos" };
const DOC: Record<string, string> = { aadhaar: "Aadhaar", pan: "PAN" };

function Item({ v, onDone }: { v: Verification; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [exp, setExp] = useState(v.expiresAt ? new Date(v.expiresAt).toISOString().slice(0, 10) : "");
  const { busy, error, run } = useAction();
  const isNoc = v.kind.startsWith("noc_");
  const review = (decision: "approve" | "reject") =>
    run(async () => {
      await adminFetch(`/verifications/${encodeURIComponent(v.id)}`, {
        method: "POST",
        body: { decision, note, expiresAt: exp ? new Date(`${exp}T23:59:59+05:30`).getTime() : undefined },
      });
      onDone();
    });
  return (
    <Panel
      icon={ShieldCheck}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {LABEL[v.kind] ?? v.kind}
          {v.documentType && <Pill>{DOC[v.documentType] ?? v.documentType}</Pill>}
        </span>
      }
      right={<span className="shrink-0 text-xs text-muted-2">Submitted {ago(v.submittedAt)}</span>}
    >
      <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-2">
        {v.kind === "kyc" ? "Owner" : <Link href={`/listings?id=${encodeURIComponent(v.subjectId)}`}>Listing</Link>}
        <CopyId id={v.subjectId} />
      </p>

      <ul className="my-4 flex flex-wrap gap-2">
        {v.files.map((f, i) => (
          <li key={i}>
            <a href={f} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-ink no-underline hover:border-input hover:bg-white/50">
              <FileText className="size-4 text-muted-2" aria-hidden />
              Document {i + 1}
              <ExternalLink className="size-3.5 text-muted-2" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>

      <div className={`grid gap-3 ${isNoc ? "sm:grid-cols-[180px_1fr]" : ""}`}>
        {isNoc && (
          <Field label="Valid until">
            <DatePicker className={field} value={exp} onChange={setExp} />
          </Field>
        )}
        <Field label="Note to the owner" hint="Needed to reject. The owner sees it.">
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3 flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => review("approve")}>Approve</Button>
        <Button size="sm" variant="destructive" disabled={busy || !note.trim()} onClick={() => review("reject")}>Reject</Button>
      </div>
      <Note error={error} />
      <SuperDelete path={`/verifications/${encodeURIComponent(v.id)}`} what="this submission and its documents" onDone={onDone} />
    </Panel>
  );
}

export default function Verifications() {
  const { data, error, loading, reload } = useAdminGet<{ items: Verification[] }>("/verifications");
  return (
    <>
      <PageHeader title="Verification queue" description="Owners’ ID documents and NOCs to approve or reject." />
      {error && <ErrorCallout>Couldn’t load the queue: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="Nothing to review">New uploads appear here as soon as an owner submits them.</EmptyState>
      ) : (
        data?.items.map((v) => <Item key={v.id} v={v} onDone={reload} />)
      )}
    </>
  );
}
