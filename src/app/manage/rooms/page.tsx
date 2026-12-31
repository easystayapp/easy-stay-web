"use client";

import { Plus } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { EmptyState, Segmented, field } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { BedChips, useView } from "@/components/manage/parts";
import { ListingPill, RowButtons, Screen, Table, Toolbar, buildingOptions, floorLabel, rupees, sizeLabel, td, TableOrCards } from "@/components/manage/ui";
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
const tenantsOf = (u: UnitView) => u.spaces.flatMap((s) => (s.tenancy ? [s.tenancy.name] : [])).join(", ");
/** A room that was never put online needs no pill of its own: most full rooms are like that. */
const OnlineState = ({ u }: { u: UnitView }) => (u.listing ? <ListingPill listing={u.listing} /> : <span className="text-xs text-muted-2">Not online</span>);

/** What the colours of the bed squares mean. */
const BedKey = () => (
  <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-2">
    <span>Each square is a bed:</span>
    {([["bg-ok-bg ring-ok/30", "taken"], ["bg-info-bg ring-info/30", "free, online"], ["bg-ink/[0.06] ring-ink/15", "free, not online"]] as const).map(([c, label]) => (
      <span key={label} className="flex items-center gap-1.5">
        <span className={`size-3 rounded-[4px] ring-1 ${c}`} aria-hidden />
        {label}
      </span>
    ))}
  </p>
);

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
  // A filter with nothing in it is left out, unless it is the one showing.
  const views = VIEWS.filter((v) => v === "all" || v === view || inScope.some(TEST[v]));
  const viewOptions = views.map((v) => [v, `${LABEL[v]} ${inScope.filter(TEST[v]).length}`] as const);
  const rows = inScope.filter((u) => TEST[view](u) && (!needle || `${u.unit.number} ${u.building.name} ${u.spaces.map((s) => s.tenancy?.name ?? "").join(" ")}`.toLowerCase().includes(needle)));

  return (
    <>
      <Toolbar>
        {/* Up to five filters don't fit across a phone: there they are a dropdown, above the search. */}
        <span className="min-w-0 max-w-full max-md:hidden"><Segmented label="Show" options={viewOptions} value={view} onChange={setView} /></span>
        <span className="flex w-full flex-wrap gap-2 sm:w-auto">
          <span className="w-full md:hidden"><Select aria-label="Show" value={view} onChange={setView} options={viewOptions} /></span>
          {d.buildings.length > 1 && (
            <Select aria-label="Property" className="sm:w-48" value={building} onChange={setBuilding} options={[["", "All properties"], ...buildingOptions(d)]} />
          )}
          <input type="search" aria-label="Search rooms" placeholder="Room or tenant" className={`${field} min-w-0 flex-1 sm:w-56 sm:flex-none`} value={q} onChange={(e) => setQ(e.target.value)} />
          {/* Rooms are added on their property's page, a floor at a time. */}
          {isOwner && (
            <ButtonLink href={building ? `/manage/properties/${building}` : d.buildings.length === 1 ? `/manage/properties/${d.buildings[0].building.id}` : "/manage/properties"} size="sm" variant="neutral" className="shrink-0">
              <Plus aria-hidden /> Add rooms
            </ButtonLink>
          )}
        </span>
      </Toolbar>

      {rows.some((u) => isPg(u.unit)) && <BedKey />}
      {rows.length === 0 ? (
        <EmptyState title="No rooms match">{view === "all" ? "Try a different search." : `Nothing under “${LABEL[view]}” right now.`}</EmptyState>
      ) : (
        <section className="admin-card @container rounded-2xl">
          <TableOrCards
            min={42}
            table={() => (
              <div>
                <Table head={["Room", "Rent", "Beds and tenants", "Online", "Actions"]} min="42rem">
                  {rows.map((u) => (
                    <tr key={u.unit.id}>
                      <td className={td("first")}>
                        <Link href={`/manage/rooms/${u.unit.id}`} className="font-bold text-ink hover:text-brand-dark">{roomName(u)}</Link>
                        <span className="block text-xs text-muted-2">{u.building.name}</span>
                        <span className="block text-xs text-muted-2">{floorLabel(u.unit.floor)} · {sizeLabel(u.unit.size)}</span>
                      </td>
                      <td className={`${td()} whitespace-nowrap tabular-nums`}>
                        <span className="block font-semibold">{rupees(u.unit.rent)}</span>
                        <span className="block text-xs text-muted-2">{isPg(u.unit) ? "a bed" : "a month"}</span>
                      </td>
                      <td className={td()}>
                        <BedChips u={u} />
                        <span className="mt-1 block text-xs text-muted-2">{tenantsOf(u) || "Nobody yet"}</span>
                      </td>
                      <td className={`${td()} whitespace-nowrap`}><OnlineState u={u} /></td>
                      <td className={td("last")}>
                        <RowButtons><ButtonLink href={`/manage/rooms/${u.unit.id}`} size="xs" variant="soft">Open</ButtonLink></RowButtons>
                      </td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
            cards={() => (
              <ul className="divide-y divide-ink/[0.07]">
                {rows.map((u) => (
                  <li key={u.unit.id}>
                    <Link href={`/manage/rooms/${u.unit.id}`} className="block space-y-2 px-4 py-3 text-sm text-ink no-underline hover:bg-white/50 hover:text-ink">
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block font-bold">{roomName(u)}</span>
                          <span className="block truncate text-xs text-muted-2">{u.building.name} · {floorLabel(u.unit.floor)} · {sizeLabel(u.unit.size)}</span>
                        </span>
                        <span className="text-right whitespace-nowrap">
                          <span className="block font-semibold tabular-nums">{rupees(u.unit.rent)}</span>
                          <span className="block text-xs text-muted-2">{isPg(u.unit) ? "a bed" : "a month"}</span>
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        <BedChips u={u} />
                        <OnlineState u={u} />
                      </span>
                      <span className="block truncate text-xs text-muted-2">{tenantsOf(u) || "Nobody yet"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          />
        </section>
      )}
    </>
  );
}
