"use client";

import { Photo } from "@/components/ui/photo";
import { Building2, Camera, Plus } from "lucide-react";
import Link from "@/components/ui/link";
import { EmptyState, Pill } from "@/components/admin/ui";
import { ManagingFor } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { Occupancy } from "@/components/manage/parts";
import { type PropertyLink, PropertyLinkButtons, usePropertyLink } from "@/components/manage/property-link";
import { KIND_LABEL, RowButtons, Screen, Table, Toolbar, rupees, td, TableOrCards } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import type { Building } from "@/lib/manage/models";
import { type BuildingStats as Stats, type BuildingView, type Dashboard, buildingStats } from "@/lib/manage/views";

const roomsLabel = (building: Building, s: Stats) => `${s.units} ${building.kind === "FLATS" ? (s.units === 1 ? "unit" : "units") : s.units === 1 ? "room" : "rooms"}`;
/** Who may stay, said plainly ("Male" alone reads like a field value). */
const FOR_WHOM: Record<Building["gender"], string> = { MALE: "Men only", FEMALE: "Women only", ANYONE: "Anyone" };
const taken = (building: Building) => (building.kind === "FLATS" ? "taken" : "beds taken");
/** Free beds and flats, and how many of them people can find online. */
const freeLabel = (s: Stats) => {
  const free = s.toLet + s.vacant;
  if (free === 0) return s.spaces === 0 ? "No rooms yet" : "Full";
  return `${free} free, ${s.toLet === 0 ? "none online" : s.toLet === free ? (free === 1 ? "online" : "all online") : `${s.toLet} online`}`;
};
const RentState = ({ s }: { s: Stats }) =>
  s.unpaidTenants > 0 ? (
    <>
      <span className="block font-semibold text-brand-dark tabular-nums">{rupees(s.unpaidAmount)}</span>
      <span className="block text-xs text-muted-2">by {s.unpaidTenants} {s.unpaidTenants === 1 ? "tenant" : "tenants"}</span>
    </>
  ) : s.occupied > 0 ? (
    <span className="block font-semibold text-ok">All paid</span>
  ) : (
    <span className="block text-muted-2">No tenants yet</span>
  );
/** What keeps rooms from going online. */
const Blockers = ({ building, s }: { building: Building; s: Stats }) =>
  building.photoUrls.length < 3 || s.units === 0 ? (
    <span className="flex flex-wrap gap-1.5">
      {building.photoUrls.length < 3 && <Pill tone="amber"><Camera className="size-3" aria-hidden /> {building.photoUrls.length} of 3 photos: rooms can’t go online</Pill>}
      {s.units === 0 && <Pill tone="amber">No rooms yet</Pill>}
    </span>
  ) : null;

export default function Properties() {
  return (
    <Screen title="Properties" description="Your PGs and buildings. Their details are shared by every room’s listing.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

function List({ d }: { d: Dashboard }) {
  const { now, isOwner, owns } = useManage();
  const linkOf = usePropertyLink();
  if (d.buildings.length === 0) {
    return isOwner ? (
      <EmptyState title="No properties yet">
        Add the PG or building first; rooms, beds and tenants go inside it.
        <span className="mt-5 flex justify-center">
          <ButtonLink href="/manage/properties/new" size="sm"><Plus aria-hidden /> Add a property</ButtonLink>
        </span>
      </EmptyState>
    ) : (
      <EmptyState title="No properties to manage">The places you look after show here once their owner’s invite is accepted.</EmptyState>
    );
  }
  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">{d.buildings.length} {d.buildings.length === 1 ? "property" : "properties"}, {d.units.length} rooms and flats</p>
        {isOwner && <ButtonLink href="/manage/properties/new" size="sm"><Plus aria-hidden /> Add property</ButtonLink>}
      </Toolbar>
      <div className="@container">
        {/* Cards (with the photo) until there is room for every column without squeezing the name. */}
        <TableOrCards
          min={56}
          table={() => (
            <section className="admin-card overflow-hidden rounded-2xl">
              <Table head={["Property", "Occupancy", "Rent unpaid", "Free", "Actions"]} min="56rem">
                {d.buildings.map((b) => <Row key={b.building.id} b={b} s={buildingStats(b, now)} mine={owns(b.building)} link={linkOf(b)} />)}
              </Table>
            </section>
          )}
          cards={() => (
            <ul className="grid gap-4 @xl:grid-cols-2">
              {d.buildings.map((b) => {
                const s = buildingStats(b, now);
                const { building } = b;
                return (
                  <li key={building.id} className="flex flex-col gap-2">
                    <Link
                      href={`/manage/properties/${building.id}`}
                      className="admin-card group flex h-full flex-col overflow-hidden rounded-2xl text-ink no-underline hover:border-blush-line hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      <span className="relative block aspect-[5/2] bg-ink/[0.05]">
                        {building.photoUrls[0] ? (
                          <Photo src={building.photoUrls[0]} sizes="(max-width: 767px) 100vw, 384px" alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                        ) : (
                          <span className="flex size-full items-center justify-center text-muted-2" aria-hidden><Building2 className="size-8" /></span>
                        )}
                        <span className="absolute top-3 left-3"><Pill>{KIND_LABEL[building.kind]}</Pill></span>
                      </span>
                      <span className="flex flex-1 flex-col gap-3 p-4">
                        <span className="min-w-0">
                          <span className="block truncate text-base font-bold">{building.name}</span>
                          <span className="block truncate text-xs text-muted-2">{building.location.locality}, {building.location.city} · {FOR_WHOM[building.gender]}</span>
                          <ManagingFor building={building} className="mt-0.5 block truncate text-xs font-semibold text-brand-dark" />
                        </span>
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            <Occupancy occupied={s.occupied} spaces={s.spaces} />
                            <span className="text-xs text-muted-2">{taken(building)}</span>
                          </span>
                          <span className="text-xs text-muted-2">{roomsLabel(building, s)}</span>
                        </span>
                        <span className="mt-auto grid grid-cols-2 gap-3 border-t border-ink/[0.07] pt-3 text-sm">
                          <span><span className="block text-xs text-muted-2">Rent unpaid</span><RentState s={s} /></span>
                          <span><span className="block text-xs text-muted-2">Free</span><span className="block font-semibold">{freeLabel(s)}</span></span>
                        </span>
                        <Blockers building={building} s={s} />
                      </span>
                    </Link>
                    {/* Outside the card's link: buttons can't sit inside one. */}
                    <span className="flex flex-wrap gap-1.5 empty:hidden"><PropertyLinkButtons link={linkOf(b)} size="sm" /></span>
                  </li>
                );
              })}
            </ul>
          )}
        />
      </div>
    </>
  );
}

function Row({ b: { building }, s, mine, link }: { b: BuildingView; s: Stats; mine: boolean; link: PropertyLink | null }) {
  const href = `/manage/properties/${building.id}`;
  return (
    <tr>
      <td className={td("first")}>
        <span className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink/[0.05] text-muted-2" aria-hidden>
            {building.photoUrls[0] ? <Photo src={building.photoUrls[0]} sizes="44px" alt="" loading="lazy" className="size-full object-cover" /> : <Building2 className="size-5" />}
          </span>
          <span className="min-w-0">
            <Link href={href} className="block font-bold text-ink hover:text-brand-dark">{building.name}</Link>
            <span className="block text-xs text-muted-2">{building.location.locality}, {building.location.city}</span>
            <span className="block text-xs text-muted-2">{KIND_LABEL[building.kind]} · {FOR_WHOM[building.gender]}</span>
            <ManagingFor building={building} className="block text-xs font-semibold text-brand-dark" />
          </span>
        </span>
        <span className="mt-2 block empty:hidden"><Blockers building={building} s={s} /></span>
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        <Occupancy occupied={s.occupied} spaces={s.spaces} />
        <span className="mt-1 block text-xs text-muted-2">{taken(building)} · {roomsLabel(building, s)}</span>
      </td>
      <td className={`${td()} whitespace-nowrap`}><RentState s={s} /></td>
      <td className={`${td()} whitespace-nowrap`}>{freeLabel(s)}</td>
      <td className={td("last")}>
        <RowButtons>
          <ButtonLink href={href} size="xs" variant="soft">Open</ButtonLink>
          {mine && <ButtonLink href={`${href}/edit`} size="xs" variant="neutral">Edit</ButtonLink>}
          <PropertyLinkButtons link={link} />
        </RowButtons>
      </td>
    </tr>
  );
}
