"use client";

import { Search } from "lucide-react";
import { Fragment, useState } from "react";
import { EmptyState, Pill, field } from "@/components/admin/ui";
import { TenantCell } from "@/components/manage/parts";
import { END_REASON_LABEL, RoomLink, Screen, Table, Toolbar, dateIN, rupees, td, useWide } from "@/components/manage/ui";
import { type Tenancy, WHOLE_UNIT, digitsOf, isActive, owedForStay } from "@/lib/manage/models";
import { type Dashboard, findBuilding, findUnit } from "@/lib/manage/views";

export default function MovedOut() {
  return (
    <Screen title="Moved out" description="Past tenants, how long they stayed and why they left. Their rent history is kept.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

const DAY = 86_400_000;
const received = (t: Tenancy) => Object.values(t.payments).reduce((a, b) => a + b, 0);
/** Rent of their stay that was never marked paid: it can still be marked on the tenant's page. */
function NeverPaid({ t }: { t: Tenancy }) {
  const owed = owedForStay(t, t.leftAt ?? 0);
  return owed > 0 ? <span className="block text-xs font-semibold text-destructive">{rupees(owed)} never paid</span> : null;
}
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** How long a stay lasted, in words: "12 days", "4 months", "1 year 2 months". */
function stayLength(days: number) {
  if (days < 31) return plural(Math.max(days, 1), "day");
  const months = Math.round(days / 30.44);
  if (months < 12) return plural(months, "month");
  const years = Math.floor(months / 12);
  return [plural(years, "year"), months % 12 ? plural(months % 12, "month") : ""].filter(Boolean).join(" ");
}
const stayDays = (t: Tenancy) => (t.leftAt ? Math.round((t.leftAt - t.joinedAt) / DAY) : null);

/** The month a tenant left, as the heading their row sits under. */
const leftMonth = (t: Tenancy) => (t.leftAt ? new Date(t.leftAt).toLocaleDateString("en-IN", { month: "long", year: "numeric" }) : "Date not recorded");

function List({ d }: { d: Dashboard }) {
  const [q, setQ] = useState("");
  // Only the layout in use is built (table from 52rem of room, cards below it).
  const [box, wide] = useWide(52);
  const past = d.tenancies.filter((t) => !isActive(t)).sort((a, b) => (b.leftAt ?? 0) - (a.leftAt ?? 0));
  if (past.length === 0) return <EmptyState title="Nobody has moved out yet">When you record a tenant’s move-out, their stay is kept here.</EmptyState>;

  const needle = q.trim().toLowerCase();
  const rows = past.filter((t) => !needle || `${t.name} ${t.phone} ${digitsOf(t.phone)}`.toLowerCase().includes(needle));
  const where = (t: Tenancy) => {
    const u = findUnit(d, t.unitId);
    if (u) return <><RoomLink u={u} />{t.bed !== WHOLE_UNIT && <span className="block text-xs text-muted-2">Bed {t.bed}</span>}</>;
    return <span className="text-muted-2">{findBuilding(d, t.buildingId)?.building.name ?? "Property removed"}, room removed</span>;
  };
  const reason = (t: Tenancy) => (t.endReason ? END_REASON_LABEL[t.endReason] : <span className="text-muted-2">Not recorded</span>);
  const stayed = (t: Tenancy) => {
    const days = stayDays(t);
    return days === null ? null : <Pill>{stayLength(days)}</Pill>;
  };

  // Rows under the month they left, newest first (the sort above keeps each month together).
  const groups: { month: string; rows: Tenancy[] }[] = [];
  for (const t of rows) {
    const month = leftMonth(t);
    if (groups.at(-1)?.month !== month) groups.push({ month, rows: [] });
    groups.at(-1)!.rows.push(t);
  }
  const known = past.flatMap((t) => stayDays(t) ?? []);
  const average = known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null;
  const total = past.reduce((a, t) => a + received(t), 0);

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">
          <span className="font-semibold text-ink">{past.length} past {past.length === 1 ? "tenant" : "tenants"}</span>
          {average !== null && <> · stayed {stayLength(average)} on average</>}
          {total > 0 && <> · <span className="whitespace-nowrap"><span className="tabular-nums">{rupees(total)}</span> rent received</span></>}
        </p>
        <label className="relative block w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-2" aria-hidden />
          <input type="search" aria-label="Search past tenants" placeholder="Name or phone" className={`${field} pl-10`} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </Toolbar>
      {rows.length === 0 ? (
        <EmptyState title="No past tenants match">Try a different search.</EmptyState>
      ) : (
        <div ref={box} className="@container">
          {wide && (
            <section className="admin-card rounded-2xl">
              <Table head={["Tenant", "Where", "Stayed", "Why they left", "Rent received"]}>
                {groups.map((g) => (
                  <Fragment key={g.month}>
                    <tr className="bg-ink/[0.025]">
                      <th colSpan={5} scope="colgroup" className="px-6 py-2 text-left text-xs font-semibold text-muted-2">
                        Left in {g.month} <span className="font-normal">· {plural(g.rows.length, "tenant")}</span>
                      </th>
                    </tr>
                    {g.rows.map((t) => (
                      <tr key={t.id}>
                        <td className={td("first")}><TenantCell t={t} /></td>
                        <td className={td()}>{where(t)}</td>
                        <td className={`${td()} whitespace-nowrap`}>
                          <span className="flex items-center gap-2">{dateIN(t.joinedAt)} {stayed(t)}</span>
                          <span className="block text-xs text-muted-2">to {t.leftAt ? dateIN(t.leftAt) : "unknown"}</span>
                        </td>
                        <td className={td()}>{reason(t)}</td>
                        <td className={`${td("last")} font-semibold whitespace-nowrap tabular-nums`}>{rupees(received(t))}<NeverPaid t={t} /></td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </Table>
            </section>
          )}

          {!wide && (
            <div className="space-y-4">
              {groups.map((g) => (
                <section key={g.month} aria-label={`Left in ${g.month}`}>
                  <h2 className="mb-2 px-1 text-xs font-semibold text-muted-2">Left in {g.month} · {plural(g.rows.length, "tenant")}</h2>
                  <ul className="grid gap-4 @[36rem]:grid-cols-2">
                    {g.rows.map((t) => (
                      <li key={t.id} className="admin-card flex flex-col gap-4 rounded-2xl p-4 text-sm">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0"><TenantCell t={t} /></div>
                          <span className="text-right text-base font-bold whitespace-nowrap tabular-nums">
                            {rupees(received(t))}
                            <span className="block text-[11px] font-normal text-muted-2">rent received</span>
                            <NeverPaid t={t} />
                          </span>
                        </div>
                        <div>{where(t)}</div>
                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-ink/[0.07] pt-3 text-xs">
                          <span className="text-muted-2">
                            {dateIN(t.joinedAt)} to {t.leftAt ? dateIN(t.leftAt) : "unknown"} {stayed(t)}
                          </span>
                          <span className="font-semibold">{reason(t)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
