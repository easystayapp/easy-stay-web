"use client";

import Link from "next/link";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { EmptyState, Segmented, field } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { BedChips, useView } from "@/components/manage/parts";
import { ListingPill, RowButtons, Screen, Table, Toolbar, buildingOptions, floorLabel, rupees, sizeLabel, td } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { isFull, isPg, occupied } from "@/lib/manage/models";
import type { Dashboard, UnitView } from "@/lib/manage/views";

const VIEWS = ["all", "vacant", "tolet", "expired", "full"] as const;
type View = (typeof VIEWS)[number];
const TEST: Record<View, (u: UnitView) => boolean> = {
  all: () => true,
  vacant: (u) => Object.values(u.unit.beds).some((b) => !occupied(b) && !b.toLet),
  tolet: (u) => u.spaces.some((s) => s.status === "toLet"),
  expired: (u) => u.listing?.status === "EXPIRED" && Object.values(u.unit.beds).some((b) => b.toLet),
  full: (u) => isFull(u.unit),
};
const LABEL: Record<View, string> = { all: "All", vacant: "Vacant, not online", tolet: "To-Let online", expired: "Listing ran out", full: "Full" };

export default function Rooms() {
  return (
    <Screen title="Rooms & beds" description="Every room and flat, with who is in each bed and what is online.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

const roomName = (u: UnitView) => `${u.unit.type === "FLAT" ? "Flat" : "Room"} ${u.unit.number}`;

function List({ d }: { d: Dashboard }) {
  const [view, setView] = useView(VIEWS, "all");
  const [building, setBuilding] = useState("");
  const [q, setQ] = useState("");
  const { isOwner } = useManage();

  if (d.units.length === 0) {
    return (
      <EmptyState title="No rooms yet">
        {d.buildings.length === 0 ? "Add a property first, then its rooms." : "Open a property and add its rooms, a floor at a time."}
        <span className={d.buildings.length === 0 && !isOwner ? "hidden" : "mt-5 flex justify-center"}>
          <ButtonLink href={d.buildings.length === 0 ? "/manage/properties/new" : `/manage/properties/${d.buildings[0].building.id}`} size="sm">
            {d.buildings.length === 0 ? "Add a property" : `Open ${d.buildings[0].building.name}`}
          </ButtonLink>
        </span>
      </EmptyState>
    );
  }

  const inScope = d.units.filter((u) => !building || u.building.id === building);
  const needle = q.trim().toLowerCase();
  const rows = inScope.filter((u) => TEST[view](u) && (!needle || `${u.unit.number} ${u.building.name} ${u.spaces.map((s) => s.tenancy?.name ?? "").join(" ")}`.toLowerCase().includes(needle)));

  return (
    <>
      <Toolbar>
        <Segmented label="Show" options={VIEWS.map((v) => [v, `${LABEL[v]} ${inScope.filter(TEST[v]).length}`] as const)} value={view} onChange={setView} />
        <span className="flex w-full flex-wrap gap-2 sm:w-auto">
          {d.buildings.length > 1 && (
            <Select aria-label="Property" className="sm:w-48" value={building} onChange={setBuilding} options={[["", "All properties"], ...buildingOptions(d)]} />
          )}
          <input type="search" aria-label="Search rooms" placeholder="Room number or tenant" className={`${field} sm:w-56`} value={q} onChange={(e) => setQ(e.target.value)} />
        </span>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyState title="No rooms match">{view === "all" ? "Try a different search." : `Nothing under “${LABEL[view]}” right now.`}</EmptyState>
      ) : (
        <section className="admin-card rounded-2xl">
          <div className="hidden md:block">
            <Table head={["Room", "Floor", "Size", "Rent", "Beds", "Online", "Actions"]} min="50rem">
              {rows.map((u) => (
                <tr key={u.unit.id}>
                  <td className={td("first")}>
                    <Link href={`/manage/rooms/${u.unit.id}`} className="font-bold">{roomName(u)}</Link>
                    <span className="block text-xs text-muted-2">{u.building.name}</span>
                  </td>
                  <td className={`${td()} whitespace-nowrap`}>{floorLabel(u.unit.floor)}</td>
                  <td className={`${td()} whitespace-nowrap`}>{sizeLabel(u.unit.size)}</td>
                  <td className={`${td()} whitespace-nowrap tabular-nums`}>
                    <span className="font-semibold">{rupees(u.unit.rent)}</span>
                    {isPg(u.unit) && <span className="text-xs text-muted-2"> a bed</span>}
                  </td>
                  <td className={td()}>
                    <BedChips u={u} />
                    <span className="mt-1 block text-xs text-muted-2">{u.spaces.filter((s) => s.tenancy).map((s) => s.tenancy?.name).join(", ")}</span>
                  </td>
                  <td className={td()}><ListingPill listing={u.listing} /></td>
                  <td className={td("last")}>
                    <RowButtons><ButtonLink href={`/manage/rooms/${u.unit.id}`} size="xs" variant="neutral">Open</ButtonLink></RowButtons>
                  </td>
                </tr>
              ))}
            </Table>
          </div>
          <ul className="divide-y divide-ink/[0.07] md:hidden">
            {rows.map((u) => (
              <li key={u.unit.id}>
                <Link href={`/manage/rooms/${u.unit.id}`} className="block space-y-2 px-4 py-3 text-sm text-ink no-underline hover:text-ink">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block font-bold">{roomName(u)}</span>
                      <span className="block truncate text-xs text-muted-2">{u.building.name} · {floorLabel(u.unit.floor)} · {sizeLabel(u.unit.size)}</span>
                    </span>
                    <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(u.unit.rent)}</span>
                  </span>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <BedChips u={u} />
                    <ListingPill listing={u.listing} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
