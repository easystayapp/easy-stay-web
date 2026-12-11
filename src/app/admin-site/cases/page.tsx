"use client";

import { Plus, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { adminFetch, ago, until } from "@/lib/client/admin-api";
import { REPORT_REASON_LABEL, type Case, type CaseStatus } from "@/lib/domain/ops";

type Row = Case & { overdue: boolean };

const STATUSES: [CaseStatus, string][] = [["open", "New"], ["acknowledged", "In progress"], ["resolved", "Resolved"], ["rejected", "Rejected"]];
const KIND: Record<string, string> = { report: "Report", grievance: "Grievance", takedown: "Takedown" };
const TARGET: Record<string, string> = { property: "Listing", user: "User", message: "Message", platform: "EasyStay" };

function CaseRow({ c, onDone }: { c: Row; onDone: () => void }) {
  const [text, setText] = useState("");
  const [hide, setHide] = useState(false);
  const { busy, error, run } = useAction();
  const act = (action: string) =>
    run(async () => {
      await adminFetch(`/cases/${encodeURIComponent(c.id)}`, { method: "POST", body: { action, resolution: text, hide } });
      onDone();
    });
  const closed = c.status === "resolved" || c.status === "rejected";
  const deadline = c.status === "open" ? c.acknowledgeBy : c.resolveBy;
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {c.kind !== "takedown" && <Pill>{KIND[c.kind] ?? c.kind}</Pill>}
          {c.overdue && <Pill tone="red">Overdue</Pill>}
          <h2 className="font-extrabold">{c.kind === "takedown" ? "Takedown notice" : REPORT_REASON_LABEL[c.reason] ?? c.reason}</h2>
        </div>
        <p className="text-xs text-muted-2">
          Filed {ago(c.createdAt)}
          {!closed && (
            <>
              {", "}
              <span className={c.overdue ? "font-bold text-brand-dark" : "font-semibold text-ink"}>
                {c.overdue
                  ? `${c.status === "open" ? "acknowledgement" : "resolution"} ${until(deadline)}`
                  : `${until(deadline)} to ${c.status === "open" ? "acknowledge" : "resolve"}`}
              </span>
            </>
          )}
        </p>
      </div>

      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-muted-2">
        {c.targetType === "property" ? <Link href={`/listings?id=${encodeURIComponent(c.targetId)}`}>Listing</Link> : TARGET[c.targetType] ?? c.targetType}
        {c.targetType !== "platform" && <CopyId id={c.targetId} />}
      </p>
      {c.details && <p className="mt-3 max-w-[70ch] rounded-xl bg-surface-2 px-4 py-3 text-sm text-ink">{c.details}</p>}

      {closed ? (
        <p className="mt-3 text-sm text-muted-2">
          <span className="font-bold text-ink">{c.status === "resolved" ? "Resolved" : "Rejected"}:</span> {c.resolution}
        </p>
      ) : (
        <div className="mt-4">
          <Field label="Reply to the person who filed it" hint="Needed to resolve or reject. They see this reply.">
            <input className={field} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {c.status === "open" && <Button size="sm" variant="neutral" disabled={busy} onClick={() => act("acknowledge")}>Acknowledge</Button>}
            <Button size="sm" disabled={busy || !text.trim()} onClick={() => act("resolve")}>Resolve</Button>
            <Button size="sm" variant="destructive" disabled={busy || !text.trim()} onClick={() => act("reject")}>Reject</Button>
            {c.targetType === "property" && (
              <label className="ml-1 flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="size-4 accent-primary" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Also hide the listing
              </label>
            )}
          </div>
        </div>
      )}
      <Note error={error} />
    </Panel>
  );
}

function Takedown({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [id, setId] = useState("");
  const [details, setDetails] = useState("");
  const { busy, error, done, run } = useAction();
  return (
    <Panel title="Start a 36-hour takedown" right={<Button size="icon-sm" variant="ghost" onClick={onClose}><X aria-hidden /><span className="sr-only">Close</span></Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Listing id">
          <input className={field} value={id} onChange={(e) => setId(e.target.value.trim())} autoFocus />
        </Field>
        <Field label="Notice reference or details">
          <input className={field} value={details} onChange={(e) => setDetails(e.target.value)} />
        </Field>
      </div>
      <Button className="mt-3" size="sm" disabled={busy || !id} onClick={async () => {
          const ok = await run(async () => { await adminFetch("/cases", { method: "POST", body: { propertyId: id, details } }); onDone(); }, "Takedown started. It’s in the New list below.");
          if (ok) { setId(""); setDetails(""); }
        }}>
        Start takedown
      </Button>
      <Note error={error} done={done} />
    </Panel>
  );
}

function Cases() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [takedown, setTakedown] = useState(false);
  const status = (sp.get("status") as CaseStatus | null) ?? "open";
  const kind = sp.get("kind");
  const overdue = sp.get("overdue") === "1";
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(sp);
    if (value === null) next.delete(key);
    else next.set(key, value);
    router.replace(`${path}?${next}`, { scroll: false });
  };
  const qs = new URLSearchParams({ status, ...(kind ? { kind } : {}), ...(overdue ? { overdue: "1" } : {}) });
  const { data, error, loading, reload } = useAdminGet<{ items: Row[] }>(`/cases?${qs}`);
  const statusLabel = STATUSES.find(([s]) => s === status)?.[1] ?? status;

  return (
    <>
      <PageHeader
        title="Grievances & takedowns"
        description="Acknowledge grievances within 24 hours and resolve them within 15 days. Takedowns must be actioned within 36 hours."
        actions={!takedown && <Button size="sm" variant="neutral" onClick={() => setTakedown(true)}><Plus aria-hidden />Start a takedown</Button>}
      />
      {takedown && <Takedown onDone={reload} onClose={() => setTakedown(false)} />}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Status" className="inline-flex rounded-xl border bg-white p-1">
          {STATUSES.map(([s, label]) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === status}
              onClick={() => setParam("status", s)}
              className={`rounded-lg px-3 py-1.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-brand ${s === status ? "bg-ink text-white" : "text-muted-2 hover:bg-surface hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {kind && (
          <button type="button" onClick={() => setParam("kind", null)} className="inline-flex items-center gap-1 rounded-full bg-blush px-3 py-1.5 text-xs font-bold text-brand-dark hover:bg-blush-2">
            {KIND[kind] ?? kind}s only <X className="size-3.5" aria-hidden /><span className="sr-only">Clear filter</span>
          </button>
        )}
        {overdue && (
          <button type="button" onClick={() => setParam("overdue", null)} className="inline-flex items-center gap-1 rounded-full bg-blush px-3 py-1.5 text-xs font-bold text-brand-dark hover:bg-blush-2">
            Overdue only <X className="size-3.5" aria-hidden /><span className="sr-only">Clear filter</span>
          </button>
        )}
      </div>

      {error && <ErrorCallout>Couldn’t load cases: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title={`No ${statusLabel.toLowerCase()} cases`}>
          {kind || overdue ? "Nothing matches these filters. Clear them to see every case with this status." : "Cases appear here when someone reports a listing or files a grievance."}
        </EmptyState>
      ) : (
        data?.items.map((c) => <CaseRow key={c.id} c={c} onDone={reload} />)
      )}
    </>
  );
}

export default function Page() {
  return <Suspense><Cases /></Suspense>;
}
