"use client";

/* eslint-disable @next/next/no-img-element -- owners' uploaded photos, on any storage host */
import { ArrowLeft, Building2, Camera, Layers, Pencil, Plus, Settings2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { CardHead, ConfirmButton, EmptyState, Pill } from "@/components/admin/ui";
import { buildingInput } from "@/components/manage/building-form";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { BedChips } from "@/components/manage/parts";
import { ManagingFor } from "@/components/manage/caretaking";
import { CaretakersCard, ForTenantsCard } from "@/components/manage/property-extras";
import { RoomDialog } from "@/components/manage/room-dialog";
import { AMENITY_LABEL, ELECTRICITY_LABEL, FURNISHING_LABEL, GENDER_LABEL, KIND_LABEL, ListingPill, Screen, Toolbar, floorLabel, rupees, sizeLabel } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { isPg } from "@/lib/manage/models";
import { type BuildingView, type UnitView, buildingStats, findBuilding } from "@/lib/manage/views";

export default function Property() {
  const { id } = useParams<{ id: string }>();
  const { data } = useManage();
  const b = data ? findBuilding(data, id) : null;
  return (
    <Screen title={b?.building.name ?? "Property"} description={b ? `${KIND_LABEL[b.building.kind]} in ${b.building.location.locality}, ${b.building.location.city}` : undefined}>
      {() => (b ? <Detail b={b} /> : <EmptyState title="Property not found">It may have been removed on another device.</EmptyState>)}
    </Screen>
  );
}

function Detail({ b }: { b: BuildingView }) {
  const router = useRouter();
  const { repo, now, owns } = useManage();
  const { busy, run } = useManageAction();
  /** Its owner, not a caretaker: only they edit its details, its caretakers and delete it. */
  const mine = owns(b.building);
  /** The floor rooms are being added to; "any" lets the dialog choose. */
  const [adding, setAdding] = useState<number | "any" | null>(null);
  const { building } = b;
  const s = buildingStats(b, now);
  const flats = building.kind === "FLATS";
  const nouns = flats ? "flats or rooms" : "rooms";

  // Planned floors with nothing added yet still show, with their "Add" link.
  const byFloor = new Map<number, UnitView[]>(building.floors.map((f) => [f.floor, []]));
  for (const u of b.units) byFloor.set(u.unit.floor, [...(byFloor.get(u.unit.floor) ?? []), u]);
  const floors = [...byFloor.keys()].sort((x, y) => x - y);
  const addedOnFloor = Object.fromEntries(floors.map((f) => [f, byFloor.get(f)?.length ?? 0]));
  const loc = building.location;
  const facts = [
    GENDER_LABEL[building.gender],
    building.furnishing && FURNISHING_LABEL[building.furnishing],
    building.food && "Food",
    ...building.amenities.map((a) => AMENITY_LABEL[a]),
    building.electricity && `Electricity: ${ELECTRICITY_LABEL[building.electricity].toLowerCase()}`,
  ].filter(Boolean);

  const remove = async () => {
    if (await run(() => repo.deleteBuilding(building.id), `${building.name} deleted.`)) router.replace("/manage/properties");
  };

  return (
    <>
      <Toolbar>
        <Link href="/manage/properties" className="flex items-center gap-1.5 text-sm font-bold"><ArrowLeft className="size-4" aria-hidden /> All properties</Link>
        <span className="flex flex-wrap gap-2">
          {mine && <ButtonLink href={`/manage/properties/${building.id}/edit`} size="sm" variant="neutral"><Pencil aria-hidden /> Edit details</ButtonLink>}
          <Button size="sm" onClick={() => setAdding("any")}><Plus aria-hidden /> Add {nouns}</Button>
        </span>
      </Toolbar>

      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title={building.name} icon={Building2} right={<span className="flex items-center gap-2"><ManagingFor building={building} className="text-xs text-muted-2" /><Pill>{KIND_LABEL[building.kind]}</Pill></span>} />
        <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-3">
            <p className="text-sm">
              {[loc.houseNumber, loc.landmark, loc.locality, loc.city, loc.pinCode].filter(Boolean).join(", ")}
            </p>
            <p className="flex flex-wrap gap-1.5">{facts.map((f) => <Pill key={String(f)}>{f}</Pill>)}</p>
            {building.description && <p className="max-w-[65ch] text-sm text-muted-2">{building.description}</p>}
            <dl className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
              {[
                [flats ? "Units" : "Rooms", String(s.units)],
                ["Occupied", `${s.occupied} of ${s.spaces}`],
                ["Online now", String(s.toLet)],
                ["Rent unpaid", s.unpaidTenants ? rupees(s.unpaidAmount) : "None"],
              ].map(([k, v]) => (
                <div key={k} className="admin-well rounded-xl px-3 py-2">
                  <dt className="text-xs text-muted-2">{k}</dt>
                  <dd className="text-base font-bold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          {building.photoUrls.length > 0 && (
            <ul className="grid w-full grid-cols-5 gap-1.5 self-start md:w-64 md:grid-cols-3">
              {building.photoUrls.slice(0, 5).map((url, i) => (
                <li key={url} className={`aspect-square overflow-hidden rounded-lg bg-ink/[0.05] ${i === 0 ? "md:col-span-2 md:row-span-2" : i > 2 ? "md:hidden" : ""}`}>
                  <img src={url} alt={`Photo ${i + 1} of ${building.name}`} loading="lazy" className="size-full object-cover" />
                </li>
              ))}
            </ul>
          )}
        </div>
        {building.photoUrls.length < 3 && (
          <p className="mx-4 mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">
            <Camera className="size-4 shrink-0" aria-hidden />
            Rooms can’t go online until this property has 3 photos ({building.photoUrls.length} so far).
            {mine ? <Link href={`/manage/properties/${building.id}/edit`} className="font-bold">Add photos</Link> : <span className="font-medium">Ask the owner to add them.</span>}
          </p>
        )}
      </section>

      {floors.length === 0 ? (
        <EmptyState title={`No ${nouns} yet`}>
          Add them a floor at a time. A run like 101 to 106 that shares a size and rent can be added in one go.
          <span className="mt-5 flex justify-center">
            <Button size="sm" onClick={() => setAdding("any")}><Plus aria-hidden /> Add {nouns}</Button>
          </span>
        </EmptyState>
      ) : (
        floors.map((f) => {
          const units = byFloor.get(f) ?? [];
          const planned = building.floors.find((x) => x.floor === f)?.rooms;
          return (
            <section key={f} className="admin-card mb-4 rounded-2xl">
              <CardHead
                title={
                  <>
                    {floorLabel(f)}
                    <span className="ml-2 text-xs font-normal text-muted-2">
                      {planned !== undefined ? `${units.length} of ${planned} added` : `${units.length} ${units.length === 1 ? "unit" : "units"}`}
                    </span>
                  </>
                }
                icon={Layers}
                right={<Button size="xs" variant="ghost" onClick={() => setAdding(f)}><Plus aria-hidden /> Add</Button>}
              />
              {units.length === 0 ? (
                <p className="px-5 py-6 text-sm text-muted-2">Nothing added on this floor yet.</p>
              ) : (
                <ul className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {units.map((u) => (
                    <li key={u.unit.id}>
                      <Link
                        href={`/manage/rooms/${u.unit.id}`}
                        className="flex h-full flex-col gap-2 rounded-xl border border-ink/[0.07] bg-white/60 p-3 text-ink no-underline hover:border-blush-line hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-base font-bold">{u.unit.type === "FLAT" ? "Flat" : "Room"} {u.unit.number}</span>
                          <span className="shrink-0 text-xs font-semibold tabular-nums">{rupees(u.unit.rent)}{isPg(u.unit) ? "/bed" : ""}</span>
                        </span>
                        <span className="text-xs text-muted-2">{sizeLabel(u.unit.size)}</span>
                        <BedChips u={u} />
                        {u.listing && (u.listing.status === "ACTIVE" || u.listing.status === "EXPIRED" || u.listing.adminBlocked) && (
                          <span className="mt-auto"><ListingPill listing={u.listing} /></span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}

      <ForTenantsCard key={`tenants-${building.id}`} building={building} />
      {mine && <CaretakersCard building={building} />}

      {mine && <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Settings" icon={Settings2} />
        <div className="divide-y divide-ink/[0.07]">
          <label className="flex items-start justify-between gap-4 px-5 py-4">
            <span className="min-w-0">
              <span className="block text-sm font-bold">Keep showing rooms when they are full</span>
              <span className="block max-w-[60ch] text-sm text-muted-2">A full room stays on EasyStay marked “Full”, so people can still find the property. Off: a room goes offline when its last bed is taken.</span>
            </span>
            <Switch
              checked={building.showWhenFull}
              disabled={busy}
              onCheckedChange={(v) => void run(() => repo.saveBuilding(buildingInput(building), building.kind, building, { showWhenFull: v }), v ? "Full rooms will stay online." : "Full rooms will go offline.")}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <span className="min-w-0">
              <span className="block text-sm font-bold">Delete this property</span>
              <span className="block max-w-[60ch] text-sm text-muted-2">
                {s.occupied > 0 ? "Tenants are staying here. Record their move-outs first." : "Removes the property, its rooms and their listings. Past tenants’ records are kept."}
              </span>
            </span>
            <ConfirmButton confirmText="Yes, delete it" disabled={busy || s.occupied > 0} onConfirm={() => void remove()}>Delete property</ConfirmButton>
          </div>
        </div>
      </section>}

      {adding !== null && <RoomDialog building={building} floor={adding === "any" ? undefined : adding} addedOnFloor={addedOnFloor} onClose={() => setAdding(null)} />}
    </>
  );
}
