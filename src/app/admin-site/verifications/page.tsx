"use client";

import { SuperDelete } from "@/components/admin/team/super-delete";
import { ExternalLink, FileText, ShieldCheck } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyId, EmptyState, ErrorCallout, Field, Flash, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { adminFetch, ago } from "@/lib/client/admin-api";
import type { Verification } from "@/lib/domain/ops";
import { DatePicker } from "@/components/ui/date-picker";

const LABEL: Record<string, string> = { kyc: "Owner identity", noc_fire: "Fire NOC", noc_structural: "Structural NOC", noc_electrical: "Electrical NOC", photos: "Listing photos" };
const DOC: Record<string, string> = { aadhaar: "Aadhaar", pan: "PAN" };

function Item({ v, onDone }: { v: Verification; onDone: (what: string) => void }) {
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
      onDone(`${decision === "approve" ? "Approved" : "Rejected"}: ${LABEL[v.kind] ?? v.kind}.`);
    });
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  // The links to the documents last five minutes, so each click asks for a fresh one. That is a
  // read, not a save: it keeps its own state and stays out of useAction, which would mark every
  // kept answer stale and reload the queue under whoever is reading a document.
  const openFile = async (i: number) => {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    setOpening(true);
    setOpenError(null);
    try {
      const fresh = await adminFetch<{ items: Verification[] }>("/verifications");
      const url = fresh.items.find((x) => x.id === v.id)?.files[i];
      if (!url) throw new Error("This document is no longer in the queue. Refresh the page.");
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (e) {
      tab?.close();
      setOpenError((e as Error).message);
    } finally {
      setOpening(false);
    }
  };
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
        {v.kind === "kyc" ? (
          <Link href={`/users?uid=${encodeURIComponent(v.subjectId)}&from=verifications`}>Open the owner</Link>
        ) : (
          <>
            <Link href={`/listings?id=${encodeURIComponent(v.subjectId)}`}>Open the listing</Link>
            {v.ownerId && <Link href={`/users?uid=${encodeURIComponent(v.ownerId)}&from=verifications`}>Open the owner</Link>}
          </>
        )}
        <CopyId id={v.subjectId} />
      </p>

      <ul className="my-4 flex flex-wrap gap-2">
        {v.files.map((_, i) => (
          <li key={i}>
            <button type="button" disabled={busy || opening} onClick={() => void openFile(i)} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold text-ink hover:border-input hover:bg-white/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              <FileText className="size-4 text-muted-2" aria-hidden />
              Document {i + 1}
              <ExternalLink className="size-3.5 text-muted-2" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </button>
          </li>
        ))}
      </ul>
      {openError && <p role="alert" className="-mt-2 mb-4 text-sm font-semibold text-brand-dark">Couldn’t open the document: {openError}</p>}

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
      <SuperDelete path={`/verifications/${encodeURIComponent(v.id)}`} what="this submission and its documents" onDone={() => onDone(`Deleted: ${LABEL[v.kind] ?? v.kind}.`)} />
    </Panel>
  );
}

export default function Verifications() {
  const { data, error, loading, reload } = useAdminGet<{ items: Verification[] }>("/verifications");
  const [flash, setFlash] = useState<string | null>(null);
  const done = (what: string) => {
    setFlash(what);
    void reload();
  };
  return (
    <>
      <PageHeader title="Verification queue" description="Owners’ ID documents and NOCs to approve or reject." />
      <Flash>{flash}</Flash>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the queue: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="Nothing to review">New uploads appear here as soon as an owner submits them.</EmptyState>
      ) : (
        data?.items.map((v) => <Item key={v.id} v={v} onDone={done} />)
      )}
    </>
  );
}
