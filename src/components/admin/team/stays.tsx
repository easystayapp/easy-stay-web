"use client";

import { BedDouble, CalendarClock, DoorOpen, IndianRupee, Smartphone, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Select, type SelectOption } from "@/components/admin/select";
import { Button } from "@/components/ui/button";
import { CardHead, EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Pill, field, useAdminGet, usePaged, useUrlState } from "@/components/admin/ui";
import { dateIN, rupees } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminCappedList, AdminTenancyRow } from "@/types/api";

const END_REASON: Record<string, string> = {
  NOTICE: "Served notice",
  MOVED_CITY: "Moved to another city",
  OTHER_PLACE: "Found another place",
  PRICE: "Rent too high",
  FACILITIES: "Unhappy with facilities",
  ASKED_TO_LEAVE: "Asked to leave",
  OTHER: "Other reason",
};

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

/** "202611" → "Nov 2026". */
const monthName = (key: string) =>
  new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4)) - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

const room = (t: AdminTenancyRow) => [t.unit && `Room ${t.unit}`, t.bed && t.bed !== "UNIT" && `Bed ${t.bed}`].filter(Boolean).join(", ");

const haystack = (t: AdminTenancyRow) =>
  `${t.name} ${t.phone ?? ""} ${(t.phone ?? "").replace(/\D/g, "")} ${t.ownerName ?? ""} ${t.building ?? ""}`.toLowerCase();

type View = "all" | "due" | "notice" | "app";
const VIEWS: { id: View; label: string; icon: LucideIcon; test: (t: AdminTenancyRow) => boolean }[] = [
  { id: "all", label: "Current stays", icon: BedDouble, test: () => true },
  { id: "due", label: "Rent due", icon: IndianRupee, test: (t) => t.unpaid.length > 0 },
  { id: "notice", label: "Moving out", icon: CalendarClock, test: (t) => t.notice !== null },
  { id: "app", label: "On the app", icon: Smartphone, test: (t) => t.linkedUid !== null },
];

function Where({ t }: { t: AdminTenancyRow }) {
  return (
    <>
      <span className="block">
        {t.buildingId ? <Link href={`/buildings/${encodeURIComponent(t.buildingId)}`} className="font-semibold">{t.building || "No name"}</Link> : "Building removed"}
        {room(t) && `, ${room(t)}`}
      </span>
      <span className="block text-xs text-muted-2">
        Owner:{" "}
        <Link href={`/users?uid=${encodeURIComponent(t.ownerId)}`} className="font-semibold">
          {t.ownerName || "No name"}
        </Link>
      </span>
    </>
  );
}

function Tenant({ t }: { t: AdminTenancyRow }) {
  return (
    <>
      <span className="block font-bold">{t.name || "No name"}</span>
      {t.phone ? (
        <a href={`tel:${t.phone.replace(/\s/g, "")}`} className="text-xs font-semibold whitespace-nowrap">{formatPhone(t.phone)}</a>
      ) : (
        <span className="text-xs text-muted-2">No phone</span>
      )}
    </>
  );
}

function StayStatus({ t }: { t: AdminTenancyRow }) {
  return (
    <>
      <span className="flex flex-wrap gap-1.5">
        {t.unpaid.length ? (
          <Pill tone="red">{t.unpaid.length === 1 ? `${monthName(t.unpaid[0])} unpaid` : `${t.unpaid.length} months unpaid`}</Pill>
        ) : (
          <Pill tone="green">Paid up</Pill>
        )}
        {t.notice && <Pill tone="amber">Leaving {dateIN(t.notice.date)}</Pill>}
        {t.linkedUid && (
          <Link href={`/users?uid=${encodeURIComponent(t.linkedUid)}`} className="no-underline">
            <Pill tone="blue">On the app</Pill>
          </Link>
        )}
      </span>
      {t.unpaid.length > 1 && <span className="mt-1 block text-xs text-muted-2">{t.unpaid.map(monthName).join(", ")}</span>}
      {t.notice && <span className="mt-1 block text-xs text-muted-2">{t.notice.byTenant ? "Tenant gave notice" : "Owner recorded notice"}{t.notice.confirmed ? ", confirmed" : ""}</span>}
    </>
  );
}

/** Phones get one card per stay instead of a table that scrolls sideways. */
function StayCards({ rows, current }: { rows: AdminTenancyRow[]; current: boolean }) {
  return (
    <ul className="divide-y divide-ink/[0.07] md:hidden">
      {rows.map((t) => (
        <li key={t.id} className="space-y-2 px-4 py-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0"><Tenant t={t} /></div>
            {current ? (
              <div className="text-right whitespace-nowrap">
                <span className="block font-semibold">{rupees(t.rent)}</span>
                {t.dueDay && <span className="block text-xs text-muted-2">due on the {ordinal(t.dueDay)}</span>}
              </div>
            ) : (
              <span className="text-xs whitespace-nowrap text-muted-2">left {t.leftAt ? dateIN(t.leftAt) : "unknown"}</span>
            )}
          </div>
          <div><Where t={t} /></div>
          {current ? <div><StayStatus t={t} /></div> : <p className="text-xs">{t.endReason ? END_REASON[t.endReason] ?? t.endReason : "Reason not recorded"}</p>}
        </li>
      ))}
    </ul>
  );
}

function CurrentTable({ rows }: { rows: AdminTenancyRow[] }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <thead>
          <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
            <th scope="col" className="px-5 py-3 font-semibold">Tenant</th>
            <th scope="col" className="px-3 py-3 font-semibold">Where</th>
            <th scope="col" className="px-3 py-3 font-semibold">Rent</th>
            <th scope="col" className="px-5 py-3 font-semibold">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/[0.07]">
          {rows.map((t) => (
            <tr key={t.id} className="align-top">
              <td className="px-5 py-3"><Tenant t={t} /></td>
              <td className="px-3 py-3"><Where t={t} /></td>
              <td className="px-3 py-3 whitespace-nowrap">
                <span className="block font-semibold">{rupees(t.rent)}</span>
                <span className="block text-xs text-muted-2">{t.dueDay ? `due on the ${ordinal(t.dueDay)}` : "due day not set"}</span>
              </td>
              <td className="px-5 py-3"><StayStatus t={t} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PastTable({ rows }: { rows: AdminTenancyRow[] }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[46rem] text-left text-sm">
        <thead>
          <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
            <th scope="col" className="px-5 py-3 font-semibold">Tenant</th>
            <th scope="col" className="px-3 py-3 font-semibold">Where</th>
            <th scope="col" className="px-3 py-3 font-semibold">Stayed</th>
            <th scope="col" className="px-5 py-3 font-semibold">Why they left</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/[0.07]">
          {rows.map((t) => (
            <tr key={t.id} className="align-top">
              <td className="px-5 py-3"><Tenant t={t} /></td>
              <td className="px-3 py-3"><Where t={t} /></td>
              <td className="px-3 py-3 whitespace-nowrap">
                <span className="block">{t.joinedAt ? dateIN(t.joinedAt) : "Unknown"}</span>
                <span className="block text-xs text-muted-2">to {t.leftAt ? dateIN(t.leftAt) : "unknown"}</span>
              </td>
              <td className="px-5 py-3">{t.endReason ? END_REASON[t.endReason] ?? t.endReason : <span className="text-muted-2">Not recorded</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Each distinct [value, label] the rows give, sorted by label: the options of a picker. */
function pickList(rows: AdminTenancyRow[], pick: (t: AdminTenancyRow) => SelectOption | null): SelectOption[] {
  const seen = new Map<string, string>();
  for (const t of rows) {
    const o = pick(t);
    if (o && !seen.has(o[0])) seen.set(o[0], o[1]);
  }
  return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
}

const STAY_FILTERS = { view: "all", f: "", owner: "", building: "", reason: "" };

/** Tenants as owners recorded them in the app. The website only reads stays; owners change them in the app. */
export function Stays({ status }: { status: "current" | "past" }) {
  const { data, error, loading, reload } = useAdminGet<AdminCappedList<AdminTenancyRow>>(`/tenancies?status=${status}`);
  // In the address, so Back from a property or an owner brings the same list.
  const [{ view: viewParam, f: filter, owner, building, reason }, setUrl] = useUrlState(STAY_FILTERS);
  const view: View = VIEWS.some((v) => v.id === viewParam) ? (viewParam as View) : "all";
  const setView = (v: View) => setUrl({ view: v });
  const setFilter = (f: string) => setUrl({ f });
  const setBuilding = (b: string) => setUrl({ building: b });
  const setReason = (r: string) => setUrl({ reason: r });
  const q = filter.trim().toLowerCase();
  const all = data?.items ?? [];
  const current = status === "current";
  const active = current ? VIEWS.find((v) => v.id === view)! : VIEWS[0];

  // The pickers offer only what the loaded stays have; a property list follows the chosen owner.
  const owners = pickList(all, (t) => [t.ownerId, t.ownerName || "No name"]);
  const ofOwner = owner ? all.filter((t) => t.ownerId === owner) : all;
  const buildings = pickList(ofOwner, (t) => (t.buildingId ? [t.buildingId, owner ? t.building || "No name" : `${t.building || "No name"} · ${t.ownerName || "No name"}`] : null));
  const reasons = pickList(all, (t) => (t.endReason ? [t.endReason, END_REASON[t.endReason] ?? t.endReason] : null));
  // The counts on the cards follow the owner and property chosen; the text filter and the card itself narrow the table.
  const scoped = ofOwner.filter((t) => !building || t.buildingId === building);
  const rows = scoped.filter((t) => active.test(t) && (!q || haystack(t).includes(q)) && (!reason || t.endReason === reason));
  const filtered = q !== "" || owner !== "" || building !== "" || reason !== "";
  const paged = usePaged(rows, [status, view, q, owner, building, reason].join("|"));
  const clear = () => setUrl({ f: "", owner: "", building: "", reason: "" });

  return (
    <>
      <PageHeader
        title={current ? "Current stays" : "Moved out"}
        description={
          current
            ? "Tenants living in owners’ properties today."
            : "Tenants whose stay ended, newest first."
        }
      />

      {current && data && (
        <div role="group" aria-label="Show" className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {VIEWS.map(({ id, label, icon: Icon, test }) => {
            const on = view === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => setView(id)}
                className={`flex items-center gap-3 rounded-2xl p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  on ? "border border-brand bg-blush text-ink ring-1 ring-brand" : "admin-card text-ink hover:border-blush-line"
                }`}
              >
                <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${on ? "bg-brand text-white" : "bg-blush text-brand"}`}>
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-2xl leading-none font-bold tabular-nums">
                    {scoped.filter(test).length}
                    {/* Every count here is of the stays that were loaded: when that list was cut short, each is a floor, not a total. */}
                    {data.capped ? "+" : ""}
                  </span>
                  <span className={`mt-1 block truncate text-xs font-semibold ${on ? "text-brand-dark" : "text-muted-2"}`}>{label}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {all.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            type="search"
            aria-label="Filter by tenant, phone, owner or building"
            placeholder="Filter by tenant, phone, owner or building"
            className={`${field} w-full rounded-full px-4 sm:w-auto sm:max-w-sm sm:min-w-56 sm:flex-1`}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <Select
            aria-label="Owner"
            className="w-full sm:w-52"
            value={owner}
            onChange={(v) => {
              setUrl({ owner: v, ...(v && !all.some((t) => t.ownerId === v && t.buildingId === building) ? { building: "" } : {}) });
            }}
            options={[["", "All owners"], ...owners]}
          />
          <Select aria-label="Property" className="w-full sm:w-52" value={building} onChange={setBuilding} options={[["", owner ? "All their properties" : "All properties"], ...buildings]} />
          {!current && reasons.length > 0 && <Select aria-label="Why they left" className="w-full sm:w-52" value={reason} onChange={setReason} options={[["", "Any reason"], ...reasons]} />}
          {filtered && (
            <Button size="sm" variant="ghost" className="shrink-0" onClick={clear}>
              <X aria-hidden />
              Clear filters
            </Button>
          )}
        </div>
      )}

      {error ? (
        <ErrorCallout onRetry={() => void reload()}>Couldn’t load stays: {error}</ErrorCallout>
      ) : loading && !data ? (
        <ListSkeleton />
      ) : !all.length ? (
        <EmptyState title={current ? "No one is staying yet" : "No one has moved out yet"}>
          {current ? "Stays appear here once owners add tenants in the app." : "Ended stays appear here once an owner marks a tenant as moved out."}
        </EmptyState>
      ) : !rows.length ? (
        <EmptyState title="No match">
          {filtered ? "No stay matches these filters." : "None right now."}
          {data?.capped && ` Only the first ${all.length} stays were searched: there are more than this page loads.`}
          {filtered && (
            <span className="mt-3 block">
              <Button size="sm" variant="neutral" onClick={clear}>Clear filters</Button>
            </span>
          )}
        </EmptyState>
      ) : (
        <>
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead
              icon={current ? BedDouble : DoorOpen}
              title={current ? "Current stays" : "Moved out"}
              right={<span className="shrink-0 text-xs text-muted-2 tabular-nums">{rows.length} shown</span>}
            />
            <StayCards rows={paged.rows} current={current} />
            {current ? <CurrentTable rows={paged.rows} /> : <PastTable rows={paged.rows} />}
            <Pager {...paged} />
          </section>
          {data?.capped && <p className="mt-3 px-1 text-xs text-muted-2">Showing the first 200 stays.</p>}
        </>
      )}
    </>
  );
}
