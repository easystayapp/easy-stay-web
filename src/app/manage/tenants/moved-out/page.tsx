"use client";

import { useState } from "react";
import { EmptyState, field } from "@/components/admin/ui";
import { TenantCell } from "@/components/manage/parts";
import { END_REASON_LABEL, RoomLink, Screen, Table, Toolbar, dateIN, rupees, td } from "@/components/manage/ui";
import { type Tenancy, WHOLE_UNIT, digitsOf, isActive } from "@/lib/manage/models";
import { type Dashboard, findBuilding, findUnit } from "@/lib/manage/views";

export default function MovedOut() {
  return (
    <Screen title="Moved out" description="Past tenants, how long they stayed and why they left. Their rent history is kept.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

const received = (t: Tenancy) => Object.values(t.payments).reduce((a, b) => a + b, 0);

function List({ d }: { d: Dashboard }) {
  const [q, setQ] = useState("");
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

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">{past.length} past {past.length === 1 ? "tenant" : "tenants"}</p>
        <input type="search" aria-label="Search past tenants" placeholder="Name or phone" className={`${field} sm:w-56`} value={q} onChange={(e) => setQ(e.target.value)} />
      </Toolbar>
      {rows.length === 0 ? (
        <EmptyState title="No past tenants match">Try a different search.</EmptyState>
      ) : (
        <section className="admin-card rounded-2xl">
          <div className="hidden md:block">
            <Table head={["Tenant", "Where", "Stayed", "Why they left", "Rent received"]} min="48rem">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className={td("first")}><TenantCell t={t} /></td>
                  <td className={td()}>{where(t)}</td>
                  <td className={`${td()} whitespace-nowrap`}>
                    {dateIN(t.joinedAt)}
                    <span className="block text-xs text-muted-2">to {t.leftAt ? dateIN(t.leftAt) : "unknown"}</span>
                  </td>
                  <td className={td()}>{reason(t)}</td>
                  <td className={`${td("last")} font-semibold whitespace-nowrap tabular-nums`}>{rupees(received(t))}</td>
                </tr>
              ))}
            </Table>
          </div>
          <ul className="divide-y divide-ink/[0.07] md:hidden">
            {rows.map((t) => (
              <li key={t.id} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><TenantCell t={t} /></div>
                  <span className="text-xs whitespace-nowrap text-muted-2">left {t.leftAt ? dateIN(t.leftAt) : "unknown"}</span>
                </div>
                <div>{where(t)}</div>
                <p className="flex flex-wrap justify-between gap-2 text-xs">
                  <span>{reason(t)}</span>
                  <span className="font-semibold tabular-nums">{rupees(received(t))} received</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
