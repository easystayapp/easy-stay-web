"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { SuperDelete } from "@/components/admin/team/super-delete";
import { EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Pill, Segmented, field, useAdminGet, useNow, usePaged, useUrlParam } from "@/components/admin/ui";
import { slotLabel, visitEndsAt } from "@/lib/manage/community";
import type { AdminVisit, AdminVisits } from "@/types/api";

const enc = encodeURIComponent;
const day = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const STATUS: Record<string, { label: string; tone: "amber" | "green" | "blue" | "gray" | "red" }> = {
  REQUESTED: { label: "Waiting for the owner", tone: "amber" },
  ACCEPTED: { label: "Accepted", tone: "green" },
  RESCHEDULED: { label: "New time suggested", tone: "blue" },
  DONE: { label: "Visited", tone: "gray" },
  CANCELLED: { label: "Cancelled", tone: "red" },
};
const FILTERS = [
  ["all", "All"],
  ["waiting", "Waiting for the owner"],
  ["upcoming", "Upcoming"],
  ["missed", "Never answered"],
] as const;
type Filter = (typeof FILTERS)[number][0];
const OPEN = ["REQUESTED", "ACCEPTED", "RESCHEDULED"];

function matches(v: AdminVisit, f: Filter, now: number) {
  const over = visitEndsAt(v) <= now;
  if (f === "waiting") return v.status === "REQUESTED" && !over;
  if (f === "upcoming") return OPEN.includes(v.status) && !over;
  if (f === "missed") return v.status === "REQUESTED" && over;
  return true;
}

function Visit({ v, now, onDeleted }: { v: AdminVisit; now: number; onDeleted: () => void }) {
  const s = STATUS[v.status] ?? { label: v.status || "Unknown", tone: "gray" as const };
  const missed = v.status === "REQUESTED" && visitEndsAt(v) <= now;
  return (
    <li className="admin-card rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-ink">
            <Link href={`/listings?id=${enc(v.propertyId)}`}>{v.propertyName || "A listing"}</Link>
          </p>
          <p className="mt-0.5 text-sm text-ink">
            {day(v.date)}
            {v.slot && `, ${slotLabel(v.slot)}`}
          </p>
        </div>
        <Pill tone={missed ? "red" : s.tone}>{missed ? "Never answered" : s.label}</Pill>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div>
          <dt className="inline text-muted-2">Asked by </dt>
          <dd className="inline">
            <Link href={`/users?uid=${enc(v.seekerId)}`} className="font-semibold">{v.seekerName || "Someone"}</Link>
            {v.seekerPhone && <span className="text-muted-2"> · {v.seekerPhone}</span>}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted-2">Owner </dt>
          <dd className="inline">
            <Link href={`/users?uid=${enc(v.ownerId)}`} className="font-semibold">{v.ownerName || "Open the owner"}</Link>
          </dd>
        </div>
        <div>
          <dt className="inline text-muted-2">Asked on </dt>
          <dd className="inline">{v.createdAt ? day(v.createdAt) : "—"}</dd>
        </div>
        <div>
          <dt className="inline text-muted-2">Last move by </dt>
          <dd className="inline">{v.lastBy === "owner" ? "the owner" : "the seeker"}</dd>
        </div>
      </dl>
      {v.note && <p className="mt-2 max-w-[80ch] text-sm whitespace-pre-line text-muted-2">“{v.note}”</p>}
      <SuperDelete path={`/visits/${enc(v.id)}`} what="this visit request" onDone={onDeleted} />
    </li>
  );
}

function Visits() {
  const sp = useSearchParams();
  const propertyId = sp.get("propertyId");
  const ownerId = sp.get("ownerId");
  const narrowed = propertyId ? `?propertyId=${enc(propertyId)}` : ownerId ? `?ownerId=${enc(ownerId)}` : "";
  const { data, error, loading, reload } = useAdminGet<AdminVisits>(`/visits${narrowed}`);
  const now = useNow();
  // In the address, so coming back from a listing or a person restores the view.
  const [filter, setFilter] = useUrlParam<Filter>("show", "all");
  const [q, setQ] = useUrlParam<string>("q", "");
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.items ?? []).filter((v) => matches(v, filter, now) && (!needle || [v.propertyName, v.seekerName, v.seekerPhone, v.ownerName].some((x) => x?.toLowerCase().includes(needle))));
  }, [data, filter, q, now]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([f]) => [f, (data?.items ?? []).filter((v) => matches(v, f, now)).length])) as Record<Filter, number>, [data, now]);
  const paged = usePaged(rows, `${filter}:${q}:${narrowed}`, 20);
  return (
    <>
      <PageHeader
        title="Visit requests"
        description={narrowed ? (propertyId ? "Visits asked for at one listing." : "Visits asked for at one owner’s places.") : "Everyone who asked to see a place, newest first. Seekers and owners settle the time between themselves; “Never answered” shows owners who let a request lapse."}
      />
      {narrowed && (
        <p className="mb-3 text-sm">
          <Link href="/visits" className="font-bold">Show every visit request</Link>
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented label="Show" options={FILTERS} value={FILTERS.some(([f]) => f === filter) ? filter : "all"} onChange={setFilter} counts={counts} />
        <input className={`${field} max-w-xs`} type="search" placeholder="Search place, person or phone" aria-label="Search visit requests" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the visit requests: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={4} />
      ) : (
        data &&
        (rows.length === 0 ? (
          <EmptyState title={data.items.length ? "No visit matches" : "No visit requests yet"}>{data.items.length ? "Try another filter or search." : "They appear here when a seeker asks to see a place."}</EmptyState>
        ) : (
          <section>
            <ul className="space-y-3">
              {paged.rows.map((v) => (
                <Visit key={v.id} v={v} now={now} onDeleted={() => void reload()} />
              ))}
            </ul>
            <Pager page={paged.page} pages={paged.pages} size={20} total={rows.length} setPage={paged.setPage} />
            {data.capped && <p className="mt-3 text-xs text-muted-2">Showing the latest {data.items.length}. Open a listing’s or an owner’s visits to see older ones.</p>}
          </section>
        ))
      )}
    </>
  );
}

export default function VisitsPage() {
  // The filter is read from the URL, which isn't known while the page is prerendered.
  return (
    <Suspense fallback={<ListSkeleton rows={4} />}>
      <Visits />
    </Suspense>
  );
}
