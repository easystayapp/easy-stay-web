"use client";

import { ExternalLink, FileText } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { adminFetch, ago } from "@/lib/client/admin-api";
import type { Verification } from "@/lib/domain/ops";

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
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 font-extrabold">
            {LABEL[v.kind] ?? v.kind}
            {v.documentType && <Pill>{DOC[v.documentType] ?? v.documentType}</Pill>}
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-muted-2">
            {v.kind === "kyc" ? "Owner" : <Link href={`/listings?id=${encodeURIComponent(v.subjectId)}`}>Listing</Link>}
            <CopyId id={v.subjectId} />
          </p>
        </div>
        <span className="text-xs text-muted-2">Submitted {ago(v.submittedAt)}</span>
      </div>

      <ul className="my-4 flex flex-wrap gap-2">
        {v.files.map((f, i) => (
          <li key={i}>
            <a href={f} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-ink no-underline hover:border-input hover:bg-surface-2">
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
            <input className={field} type="date" value={exp} onChange={(e) => setExp(e.target.value)} />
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
    </Panel>
  );
}

export default function Verifications() {
  const { data, error, loading, reload } = useAdminGet<{ items: Verification[] }>("/verifications");
  return (
    <>
      <PageHeader title="Verification queue" description="Identity documents and NOCs owners uploaded on the website. Open each file, then approve or reject it." />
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
