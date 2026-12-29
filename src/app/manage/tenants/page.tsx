"use client";

import { useState } from "react";
import { Select } from "@/components/admin/select";
import { EmptyState, Segmented, field } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { PaidButton, StayPills, TenantCell, useView } from "@/components/manage/parts";
import { InviteLink } from "@/components/manage/tenant-extras";
import { RentPill, RoomLink, Screen, Table, Toolbar, buildingOptions, dateIN, ordinal, rupees, td, useWide } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { type Tenancy, WHOLE_UNIT, digitsOf, isActive, rentDueDay, unitName, unpaidMonths } from "@/lib/manage/models";
import { type Dashboard, type UnitView, findUnit, oldestUnpaid, rentOverdue } from "@/lib/manage/views";

const VIEWS = ["all", "due", "notice"] as const;
type View = (typeof VIEWS)[number];
const LABEL: Record<View, string> = { all: "Everyone", due: "Rent unpaid", notice: "Moving out" };

export default function Tenants() {
  return (
    <Screen title="Current tenants" description="Everyone staying with you, what they owe and who is leaving.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

/** The room, then the bed and how long they have been there. */
const Where = ({ u, t }: { u: UnitView | null; t: Tenancy }) => (
  <>
    {u ? <RoomLink u={u} /> : <span className="text-muted-2">Room removed</span>}
    <span className="block text-xs text-muted-2">{t.bed !== WHOLE_UNIT && `Bed ${t.bed} · `}since {dateIN(t.joinedAt)}</span>
  </>
);

function List({ d }: { d: Dashboard }) {
  const { now } = useManage();
  const [view, setView] = useView(VIEWS, "all");
  const [building, setBuilding] = useState("");
  const [q, setQ] = useState("");
  // A table from 56rem of room, cards below it: only the one in use is rendered.
  const [box, wide] = useWide(56);
  const current = d.tenancies.filter(isActive);

  if (current.length === 0) {
    return (
      <EmptyState title="No tenants yet">
        Open a room and add the tenant to their bed. Rent is tracked from the month you add them.
        <span className="mt-5 flex justify-center">
          <ButtonLink href="/manage/rooms" size="sm">Go to rooms</ButtonLink>
        </span>
      </EmptyState>
    );
  }

  const test: Record<View, (t: Tenancy) => boolean> = { all: () => true, due: (t) => unpaidMonths(t, now).length > 0, notice: (t) => t.notice !== null };
  const inScope = current.filter((t) => !building || t.buildingId === building);
  const needle = q.trim().toLowerCase();
  const rows = inScope
    .filter((t) => {
      if (!test[view](t)) return false;
      if (!needle) return true;
      const u = findUnit(d, t.unitId);
      return `${t.name} ${t.phone} ${digitsOf(t.phone)} ${u ? `${u.building.name} ${unitName(u.unit)} ${u.unit.number}` : ""}`.toLowerCase().includes(needle);
    })
    .sort((a, b) => Number(rentOverdue(b, now)) - Number(rentOverdue(a, now)) || a.name.localeCompare(b.name))
    .map((t) => ({ t, u: findUnit(d, t.unitId), month: oldestUnpaid(t, now) }));

  return (
    <>
      <Toolbar>
        <Segmented label="Show" options={VIEWS.map((v) => [v, `${LABEL[v]} ${inScope.filter(test[v]).length}`] as const)} value={view} onChange={setView} />
        <span className="flex w-full flex-wrap gap-2 sm:w-auto">
          {d.buildings.length > 1 && (
            <Select aria-label="Property" className="sm:w-48" value={building} onChange={setBuilding} options={[["", "All properties"], ...buildingOptions(d)]} />
          )}
          <input type="search" aria-label="Search tenants" placeholder="Name, phone or room" className={`${field} sm:w-56`} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyState title="No tenants match">{view === "due" ? "Everyone here is paid up." : view === "notice" ? "Nobody has a move-out date." : "Try a different search."}</EmptyState>
      ) : (
        <section ref={box} className="admin-card @container rounded-2xl">
          {wide ? (
            <Table head={["Tenant", "Where", "Rent", "Status", "Actions"]} min="56rem">
              {rows.map(({ t, u, month }) => (
                <tr key={t.id}>
                  <td className={td("first")}><TenantCell t={t} /></td>
                  <td className={td()}><Where u={u} t={t} /></td>
                  <td className={`${td()} whitespace-nowrap`}>
                    <span className="block font-semibold tabular-nums">{rupees(t.rent)}</span>
                    <span className="block text-xs text-muted-2">due on the {ordinal(rentDueDay(t))}</span>
                  </td>
                  <td className={td()}>
                    <span className="flex flex-wrap gap-1.5"><RentPill t={t} now={now} /><StayPills t={t} now={now} /></span>
                    <span className="mt-1.5 block empty:hidden"><InviteLink t={t} /></span>
                  </td>
                  <td className={`${td("last")} w-[1%]`}>
                    {/* One line: the paid button (two buttons while it asks "Mark unpaid / Keep") and Open. */}
                    <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                      {month && <PaidButton t={t} month={month} size="xs" />}
                      <ButtonLink href={`/manage/tenants/${t.id}`} size="xs" variant="neutral">Open</ButtonLink>
                    </span>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
          <ul className="divide-y divide-ink/[0.07]">
            {rows.map(({ t, u, month }) => (
              // A phone: the tenant and the rent on top, the room under them. A wider card puts the room between them.
              <li key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-4 py-3 text-sm @[36rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] @[36rem]:px-5">
                <div className="min-w-0"><TenantCell t={t} /></div>
                <div className="col-span-2 row-start-2 min-w-0 @[36rem]:col-span-1 @[36rem]:col-start-2 @[36rem]:row-start-1"><Where u={u} t={t} /></div>
                <div className="text-right whitespace-nowrap @[36rem]:col-start-3">
                  <span className="block font-semibold tabular-nums">{rupees(t.rent)}</span>
                  <span className="block text-xs text-muted-2">due on the {ordinal(rentDueDay(t))}</span>
                </div>
                <div className="col-span-2 flex flex-wrap items-center gap-2 @[36rem]:col-span-3">
                  <span className="flex flex-wrap gap-1.5"><RentPill t={t} now={now} /><StayPills t={t} now={now} /></span>
                  {month && <span className="ml-auto"><PaidButton t={t} month={month} /></span>}
                </div>
                <div className="col-span-2 empty:hidden @[36rem]:col-span-3"><InviteLink t={t} /></div>
              </li>
            ))}
          </ul>
          )}
        </section>
      )}
    </>
  );
}
