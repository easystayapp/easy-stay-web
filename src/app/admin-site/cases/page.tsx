"use client";

import { SuperDelete } from "@/components/admin/team/super-delete";
import { Gavel, Plus, Scale, X } from "lucide-react";
import Link from "@/components/ui/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmButton, CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, Segmented, field, useAction, useAdminGet } from "@/components/admin/ui";
import { AdminApiError, adminFetch, ago, until } from "@/lib/client/admin-api";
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
    <Panel
      icon={c.kind === "takedown" ? Gavel : Scale}
      title={
        <span className="flex flex-wrap items-center gap-1.5">
          {c.kind === "takedown" ? "Takedown notice" : REPORT_REASON_LABEL[c.reason] ?? c.reason}
          {c.kind !== "takedown" && <Pill>{KIND[c.kind] ?? c.kind}</Pill>}
          {c.overdue && <Pill tone="red">Overdue</Pill>}
        </span>
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-2">
          {c.targetType === "property" ? (
            <Link href={`/listings?id=${encodeURIComponent(c.targetId)}`}>Open the listing</Link>
          ) : c.targetType === "user" ? (
            <Link href={`/users?uid=${encodeURIComponent(c.targetId)}`}>Open the person</Link>
          ) : (
            TARGET[c.targetType] ?? c.targetType
          )}
          {c.targetType !== "platform" && <CopyId id={c.targetId} />}
        </p>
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
      {c.details && <p className="mt-3 max-w-[70ch] rounded-xl admin-well px-4 py-3 text-sm text-ink">{c.details}</p>}

      {closed ? (
        <p className="mt-3 text-sm text-muted-2">
          <span className="font-bold text-ink">{c.status === "resolved" ? "Resolved" : "Rejected"}:</span> {c.resolution}
        </p>
      ) : (
        <div className="mt-4">
          <Field label="Reply to the person who filed it" hint="Needed to resolve or reject. They see this reply.">
            <textarea className={`${field} h-24 resize-y py-2`} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {c.status === "open" && <Button size="sm" variant="neutral" disabled={busy} onClick={() => act("acknowledge")}>Acknowledge</Button>}
            {/* Closing sends the reply and can't be reopened; hiding a listing with it takes a second click. */}
            {hide ? (
              <ConfirmButton confirmText="Yes, resolve and hide the listing" disabled={busy || !text.trim()} onConfirm={() => act("resolve")}>Resolve and hide</ConfirmButton>
            ) : (
              <ConfirmButton confirmText="Yes, resolve and send the reply" disabled={busy || !text.trim()} onConfirm={() => act("resolve")}>Resolve</ConfirmButton>
            )}
            <ConfirmButton confirmText="Yes, reject and send the reply" disabled={busy || !text.trim()} onConfirm={() => act("reject")}>Reject</ConfirmButton>
            {c.targetType === "property" && (
              <label className="ml-1 flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="size-4 accent-primary" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Also hide the listing
              </label>
            )}
          </div>
        </div>
      )}
      <Note error={error} />
      <SuperDelete path={`/cases/${encodeURIComponent(c.id)}`} what="this case" onDone={onDone} />
    </Panel>
  );
}

/** The listing a typed id belongs to, as much of it as tells one listing from another. */
type Found = { id: string; title: string; where: string; owner: string | null };

function Takedown({ onDone, onClose, onStarted }: { onDone: () => void; onClose: () => void; onStarted: () => void }) {
  const [id, setId] = useState("");
  const [details, setDetails] = useState("");
  const { busy, error, done, run } = useAction();
  // An id is 20 characters nobody can read back: the clock starts only on a listing that was looked up and named.
  const [found, setFound] = useState<Found | null>(null);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const listing = found?.id === id ? found : null;
  const find = async () => {
    if (!id || finding) return;
    const asked = id;
    setFinding(true);
    setFindError(null);
    try {
      // A read: plain adminFetch, so nothing is told that the console's data changed.
      const l = await adminFetch<{ title: string; locality: string; city: string; ownerName: string | null }>(`/properties/${encodeURIComponent(asked)}`);
      setFound({ id: asked, title: l.title, where: [l.locality, l.city].filter(Boolean).join(", "), owner: l.ownerName });
    } catch (e) {
      setFound(null);
      setFindError(e instanceof AdminApiError && e.status === 404 ? "No listing has this id. Copy it from the listing’s page." : `Couldn’t look the listing up: ${(e as Error).message}`);
    } finally {
      setFinding(false);
    }
  };
  const start = async () => {
    const ok = await run(async () => { await adminFetch("/cases", { method: "POST", body: { propertyId: id, details } }); onDone(); }, "Takedown started. It’s in the New list.");
    if (ok) onStarted();
    if (ok) { setId(""); setDetails(""); setFound(null); }
  };
  return (
    <Panel icon={Gavel} title="Start a 36-hour takedown" right={<Button size="icon-sm" variant="ghost" onClick={onClose}><X aria-hidden /><span className="sr-only">Close</span></Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Listing id" error={findError}>
          {/* Enter looks the listing up; it never starts the clock. */}
          <input
            className={`${field} font-mono`}
            value={id}
            spellCheck={false}
            autoFocus
            onChange={(e) => { setId(e.target.value.trim()); setFindError(null); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !listing) void find();
            }}
          />
        </Field>
        <Field label="Notice reference or details">
          <input className={field} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
        </Field>
      </div>
      {listing ? (
        <div className="mt-3">
          <p className="max-w-[70ch] rounded-xl admin-well px-4 py-3 text-sm">
            <span className="font-bold text-ink">{listing.title || "Untitled listing"}</span>
            <span className="text-muted-2">{listing.where && `, ${listing.where}`}{listing.owner && ` · ${listing.owner}`}</span>
          </p>
          <div className="mt-3">
            <ConfirmButton confirmText={`Yes, start the 36 hours for “${listing.title || "this listing"}”`} disabled={busy} onConfirm={() => void start()}>
              Start takedown
            </ConfirmButton>
          </div>
        </div>
      ) : (
        <Button className="mt-3" size="sm" variant="neutral" loading={finding} disabled={!id} onClick={() => void find()}>
          Find the listing
        </Button>
      )}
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
  const { data, error, loading, reload } = useAdminGet<{ items: Row[]; next: number | null }>(`/cases?${qs}`);
  const statusLabel = overdue ? "Overdue" : (STATUSES.find(([s]) => s === status)?.[1] ?? status);
  // Later pages (50 at a time, oldest first), kept beside the first and dropped when the filters change.
  const view = qs.toString();
  const [more, setMore] = useState<{ view: string; items: Row[]; next: number | null } | null>(null);
  const extra = more?.view === view ? more : null;
  const next = extra ? extra.next : (data?.next ?? null);
  const older = useAction();
  const showMore = () =>
    older.run(async () => {
      const page = await adminFetch<{ items: Row[]; next: number | null }>(`/cases?${view}&after=${next}`);
      setMore({ view, items: [...(extra?.items ?? []), ...page.items], next: page.next });
    });
  // Acting on a case moves it out of this list (its status changed, or it was deleted). Take it out of
  // the later pages here and ask for the first page again: the pages already loaded stay open.
  const refresh = (id: string) => {
    setMore((m) => (m ? { ...m, items: m.items.filter((c) => c.id !== id) } : m));
    return reload();
  };
  // The first page, asked for again, can now reach into what a later page already showed: list each case once.
  const first = data?.items ?? [];
  const firstIds = new Set(first.map((c) => c.id));
  const rows = [...first, ...(extra?.items ?? []).filter((c) => !firstIds.has(c.id))];

  return (
    <>
      <PageHeader
        title="Grievances & takedowns"
        description="Grievances: reply in 24 hours, resolve in 15 days. Takedowns: 36 hours."
      />
      {takedown && <Takedown onDone={reload} onClose={() => setTakedown(false)} onStarted={() => { if (status !== "open" || overdue) router.replace(path, { scroll: false }); }} />}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {/* Overdue cases are new and acknowledged ones together, so the status tabs give way to that view. */}
        {!overdue && <Segmented label="Status" options={STATUSES} value={status as CaseStatus} onChange={(s) => setParam("status", s)} />}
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
        {!takedown && (
          <Button size="sm" variant="neutral" className="ml-auto" onClick={() => setTakedown(true)}>
            <Plus aria-hidden />
            Start a takedown
          </Button>
        )}
      </div>

      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load cases: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title={`No ${statusLabel.toLowerCase()} cases`}>
          {kind || overdue ? "Nothing matches these filters. Clear them to see every case with this status." : "Cases appear here when someone reports a listing or files a grievance."}
        </EmptyState>
      ) : (
        <>
          {rows.map((c) => <CaseRow key={c.id} c={c} onDone={() => void refresh(c.id)} />)}
          {next !== null && (
            <div className="text-center">
              <Button size="sm" variant="neutral" loading={older.busy} onClick={() => void showMore()}>Show the next 50</Button>
              <Note error={older.error} />
            </div>
          )}
        </>
      )}
    </>
  );
}

export default function Page() {
  return <Suspense><Cases /></Suspense>;
}
