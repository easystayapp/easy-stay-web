"use client";

/* eslint-disable @next/next/no-img-element -- owners' uploaded photos, on any storage host */
import { Building2, Plus } from "lucide-react";
import Link from "next/link";
import { EmptyState, Pill } from "@/components/admin/ui";
import { ManagingFor } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { Occupancy } from "@/components/manage/parts";
import { GENDER_LABEL, KIND_LABEL, RowButtons, Screen, Table, Toolbar, rupees, td } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import type { Building } from "@/lib/manage/models";
import { type BuildingStats as Stats, type BuildingView, type Dashboard, buildingStats } from "@/lib/manage/views";

const roomsLabel = (building: Building, s: Stats) => `${s.units} ${building.kind === "FLATS" ? (s.units === 1 ? "unit" : "units") : s.units === 1 ? "room" : "rooms"}`;
const StatusPills = ({ building, s }: { building: Building; s: Stats }) => (
  <>
    {s.toLet > 0 && <Pill tone="blue">{s.toLet} online</Pill>}
    {s.vacant > 0 && <Pill>{s.vacant} vacant</Pill>}
    {s.unpaidTenants > 0 && <Pill tone="red">{rupees(s.unpaidAmount)} unpaid</Pill>}
    {building.photoUrls.length < 3 && <Pill tone="amber">Needs 3 photos to go online</Pill>}
    {s.units === 0 && <Pill tone="amber">No rooms yet</Pill>}
  </>
);

export default function Properties() {
  return (
    <Screen title="Properties" description="Your PGs and buildings. Their details are shared by every room’s listing.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

function List({ d }: { d: Dashboard }) {
  const { now, isOwner, owns } = useManage();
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
        <section className="admin-card hidden overflow-hidden rounded-2xl @[42rem]:block">
          <Table head={["Property", "Location", "Occupancy", "Status", "Actions"]} min="42rem">
            {d.buildings.map((b) => <Row key={b.building.id} b={b} s={buildingStats(b, now)} mine={owns(b.building)} />)}
          </Table>
        </section>
        <ul className="grid gap-4 @xl:grid-cols-2 @[42rem]:hidden">
          {d.buildings.map((b) => {
            const s = buildingStats(b, now);
            const { building } = b;
            return (
              <li key={building.id}>
                <Link
                  href={`/manage/properties/${building.id}`}
                  className="admin-card group flex h-full flex-col overflow-hidden rounded-2xl text-ink no-underline hover:border-blush-line hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                >
                  <span className="relative block aspect-[16/9] bg-ink/[0.05]">
                    {building.photoUrls[0] ? (
                      <img src={building.photoUrls[0]} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
                    ) : (
                      <span className="flex size-full items-center justify-center text-muted-2" aria-hidden><Building2 className="size-8" /></span>
                    )}
                    <span className="absolute top-3 left-3"><Pill>{KIND_LABEL[building.kind]}</Pill></span>
                  </span>
                  <span className="flex flex-1 flex-col gap-3 p-4">
                    <span className="min-w-0">
                      <span className="block truncate text-base font-bold">{building.name}</span>
                      <span className="block truncate text-xs text-muted-2">{building.location.locality}, {building.location.city} · {GENDER_LABEL[building.gender]}</span>
                      <ManagingFor building={building} className="mt-0.5 block truncate text-xs font-semibold text-brand-dark" />
                    </span>
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <Occupancy occupied={s.occupied} spaces={s.spaces} />
                      <span className="text-xs text-muted-2">{roomsLabel(building, s)}</span>
                    </span>
                    <span className="mt-auto flex flex-wrap gap-1.5">
                      <StatusPills building={building} s={s} />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function Row({ b: { building }, s, mine }: { b: BuildingView; s: Stats; mine: boolean }) {
  const href = `/manage/properties/${building.id}`;
  return (
    <tr>
      <td className={td("first")}>
        <span className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ink/[0.05] text-muted-2" aria-hidden>
            {building.photoUrls[0] ? <img src={building.photoUrls[0]} alt="" loading="lazy" className="size-full object-cover" /> : <Building2 className="size-5" />}
          </span>
          <span className="min-w-0">
            <Link href={href} className="block font-bold text-ink hover:text-brand-dark">{building.name}</Link>
            <span className="block text-xs text-muted-2">{KIND_LABEL[building.kind]} · {GENDER_LABEL[building.gender]}</span>
            <ManagingFor building={building} className="block text-xs font-semibold text-brand-dark" />
          </span>
        </span>
      </td>
      <td className={td()}>
        {building.location.locality}
        <span className="block text-xs text-muted-2">{building.location.city}</span>
      </td>
      <td className={td()}>
        <Occupancy occupied={s.occupied} spaces={s.spaces} />
        <span className="mt-1 block text-xs text-muted-2">{roomsLabel(building, s)}</span>
      </td>
      <td className={td()}>
        <span className="flex flex-wrap gap-1.5">
          <StatusPills building={building} s={s} />
          {s.toLet === 0 && s.vacant === 0 && s.unpaidTenants === 0 && s.units > 0 && building.photoUrls.length >= 3 && <Pill tone="green">Full, rent paid</Pill>}
        </span>
      </td>
      <td className={td("last")}>
        <RowButtons>
          <ButtonLink href={href} size="xs" variant="neutral">Open</ButtonLink>
          {mine && <ButtonLink href={`${href}/edit`} size="xs" variant="neutral">Edit</ButtonLink>}
        </RowButtons>
      </td>
    </tr>
  );
}
