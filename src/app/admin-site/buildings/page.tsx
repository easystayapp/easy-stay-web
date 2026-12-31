"use client";

import { Ban, Building, IndianRupee, MessageSquareWarning, UsersRound, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { rememberList } from "@/components/admin/list-return";
import { CardHead, EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Pill, field, useAdminGet, useNow, usePaged, useUrlState } from "@/components/admin/ui";
import { KIND_LABEL, Occupancy, teamPaused } from "@/components/admin/team/building-parts";
import { planText } from "@/components/admin/team/labels";
import { rupees } from "@/lib/client/admin-api";
import type { AdminBuildingRow, AdminCappedList } from "@/types/api";

type View = "all" | "unpaid" | "complaints" | "blocked" | "team";
const VIEWS: { id: View; label: string; icon: LucideIcon; test: (b: AdminBuildingRow, now: number) => boolean }[] = [
  { id: "all", label: "PGs & buildings", icon: Building, test: () => true },
  { id: "unpaid", label: "Rent unpaid", icon: IndianRupee, test: (b) => b.unpaidTenants > 0 },
  { id: "complaints", label: "Complaints waiting", icon: MessageSquareWarning, test: (b) => b.waitingComplaints > 0 },
  { id: "blocked", label: "Listings blocked", icon: Ban, test: (b) => b.blockedListings > 0 },
  { id: "team", label: "Caretakers paused", icon: UsersRound, test: teamPaused },
];

const haystack = (b: AdminBuildingRow) =>
  `${b.name} ${b.city} ${b.locality} ${b.ownerName ?? ""} ${b.ownerPhone ?? ""} ${(b.ownerPhone ?? "").replace(/\D/g, "")}`.toLowerCase();

const where = (b: AdminBuildingRow) => [b.locality, b.city].filter(Boolean).join(", ") || "No address";

/** What needs a look: complaints waiting, blocked listings, caretakers who can't work. */
function Flags({ b, now }: { b: AdminBuildingRow; now: number }) {
  const flags = [
    b.waitingComplaints > 0 && <Pill key="c" tone="amber">{b.waitingComplaints} {b.waitingComplaints === 1 ? "complaint" : "complaints"} waiting</Pill>,
    b.blockedListings > 0 && <Pill key="b" tone="red">{b.blockedListings} blocked</Pill>,
    teamPaused(b, now) && <Pill key="t" tone="gray">Caretakers paused</Pill>,
    b.ownerRole === "blocked" && <Pill key="o" tone="red">Owner blocked</Pill>,
  ].filter(Boolean);
  return flags.length ? <span className="flex flex-wrap gap-1.5">{flags}</span> : <span className="text-xs text-muted-2">Nothing open</span>;
}

function Rent({ b }: { b: AdminBuildingRow }) {
  return (
    <>
      <span className="block font-semibold tabular-nums">
        {rupees(b.collected)} <span className="font-normal text-muted-2">of {rupees(b.expected)}</span>
      </span>
      <span className={`block text-xs tabular-nums ${b.unpaidTenants ? "font-semibold text-brand-dark" : "text-muted-2"}`}>
        {b.unpaidTenants ? `${rupees(b.unpaidAmount)} owed by ${b.unpaidTenants}` : b.staying ? "Everyone paid up" : "No tenants"}
      </span>
    </>
  );
}

function Owner({ b, now }: { b: AdminBuildingRow; now: number }) {
  return (
    <>
      <Link href={b.ownerId.startsWith("fo_") ? `/field/owners/${encodeURIComponent(b.ownerId)}` : `/users?uid=${encodeURIComponent(b.ownerId)}`} className="block font-semibold">{b.ownerName || "No name"}</Link>
      <span className="block text-xs text-muted-2">{planText(b.ownerPlan, now)}</span>
    </>
  );
}

function Cards({ rows, now }: { rows: AdminBuildingRow[]; now: number }) {
  return (
    <ul className="divide-y divide-ink/[0.07] xl:hidden">
      {rows.map((b) => (
        <li key={b.id} className="space-y-2.5 px-4 py-3.5 text-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Link href={`/buildings/${encodeURIComponent(b.id)}`} className="block font-bold text-ink">{b.name || "No name"}</Link>
              <span className="block text-xs text-muted-2">{KIND_LABEL[b.kind] ?? b.kind} · {where(b)}</span>
            </div>
            <div className="w-28 shrink-0"><Occupancy occupied={b.occupied} spaces={b.spaces} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0"><Owner b={b} now={now} /></div>
            <div className="min-w-0"><Rent b={b} /></div>
          </div>
          <Flags b={b} now={now} />
        </li>
      ))}
    </ul>
  );
}

function TableView({ rows, now }: { rows: AdminBuildingRow[]; now: number }) {
  return (
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[56rem] text-left text-sm">
        <thead>
          <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
            <th scope="col" className="px-5 py-3 font-semibold">Property</th>
            <th scope="col" className="px-3 py-3 font-semibold">Owner</th>
            <th scope="col" className="w-40 px-3 py-3 font-semibold">Occupied</th>
            <th scope="col" className="px-3 py-3 font-semibold">Rent this month</th>
            <th scope="col" className="px-5 py-3 font-semibold">Needs a look</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/[0.07]">
          {rows.map((b) => (
            <tr key={b.id} className="align-top">
              <td className="px-5 py-3">
                <Link href={`/buildings/${encodeURIComponent(b.id)}`} className="block font-bold text-ink">{b.name || "No name"}</Link>
                <span className="block text-xs text-muted-2">{KIND_LABEL[b.kind] ?? b.kind} · {where(b)}</span>
              </td>
              <td className="px-3 py-3"><Owner b={b} now={now} /></td>
              <td className="px-3 py-3"><Occupancy occupied={b.occupied} spaces={b.spaces} /></td>
              <td className="px-3 py-3"><Rent b={b} /></td>
              <td className="px-5 py-3"><Flags b={b} now={now} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const BUILDING_FILTERS = { view: "all", f: "" };

function Buildings() {
  const owner = useSearchParams().get("owner");
  const now = useNow();
  const { data, error, loading, reload } = useAdminGet<AdminCappedList<AdminBuildingRow>>(owner ? `/buildings?owner=${encodeURIComponent(owner)}` : "/buildings");
  // In the address, so Back from a property brings the same list.
  const [{ view: viewParam, f: filter }, setUrl] = useUrlState(BUILDING_FILTERS);
  const view: View = VIEWS.some((v) => v.id === viewParam) ? (viewParam as View) : "all";
  const setView = (v: View) => setUrl({ view: v });
  const setFilter = (f: string) => setUrl({ f });
  // A property opened from here links back to this list as it is filtered now.
  useEffect(() => rememberList("/buildings"), [owner, viewParam, filter]);
  const q = filter.trim().toLowerCase();
  const all = data?.items ?? [];
  const active = VIEWS.find((v) => v.id === view)!;
  const rows = all.filter((b) => active.test(b, now) && (!q || haystack(b).includes(q)));
  const paged = usePaged(rows, `${owner}|${view}|${q}`);
  const ownerName = owner ? all[0]?.ownerName : null;

  return (
    <>
      <PageHeader
        title={owner ? `${ownerName || "This owner"}’s PGs & buildings` : "PGs & buildings"}
        description="Every PG owners run on EasyStay: rooms, tenants, rent and complaints."
        actions={owner ? <Link href="/buildings" className="text-sm font-bold">Show every owner</Link> : undefined}
      />

      {data && all.length > 0 && (
        <div role="group" aria-label="Show" className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {VIEWS.map(({ id, label, icon: Icon, test }) => {
            const on = view === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => setView(id)}
                className={`flex items-center gap-3 rounded-2xl p-3 text-left sm:p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  on ? "border border-brand bg-blush text-ink ring-1 ring-brand" : "admin-card text-ink hover:border-blush-line"
                }`}
              >
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${on ? "bg-brand text-white" : "bg-blush text-brand"}`}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-2xl leading-none font-bold tabular-nums">
                    {all.filter((b) => test(b, now)).length}
                    {/* Every count here is of the properties that were loaded: when that list was cut short, each is a floor, not a total. */}
                    {data.capped ? "+" : ""}
                  </span>
                  <span className={`mt-1 block text-xs leading-tight font-semibold ${on ? "text-brand-dark" : "text-muted-2"}`}>{label}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {all.length > 0 && (
        <div className="mb-4">
          <input
            type="search"
            aria-label="Filter by property, area, owner or phone"
            placeholder="Filter by property, area, owner or phone"
            className={`${field} w-full rounded-full px-4 sm:max-w-sm`}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      )}

      {error ? (
        <ErrorCallout onRetry={() => void reload()}>Couldn’t load PGs and buildings: {error}</ErrorCallout>
      ) : loading && !data ? (
        <ListSkeleton />
      ) : !all.length ? (
        <EmptyState title={owner ? "This owner has no PGs or buildings" : "No PGs or buildings yet"}>
          Properties appear here once owners add them in the app or on owner.easystay.in.
        </EmptyState>
      ) : !rows.length ? (
        <EmptyState title="No match">
          {q ? `No property here matches “${filter.trim()}”.` : "None right now."}
          {data?.capped && ` Only the first ${all.length} properties were searched. Open an owner’s properties to search all of theirs.`}
        </EmptyState>
      ) : (
        <>
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead icon={active.icon} title={active.label} right={<span className="shrink-0 text-xs text-muted-2 tabular-nums">{rows.length} shown</span>} />
            <Cards rows={paged.rows} now={now} />
            <TableView rows={paged.rows} now={now} />
            <Pager {...paged} />
          </section>
          {data?.capped && <p className="mt-3 px-1 text-xs text-muted-2">Showing the first 200. Open an owner’s properties to see all of theirs.</p>}
        </>
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Buildings />
    </Suspense>
  );
}
