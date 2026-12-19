"use client";

import { ArrowLeft, BedDouble, DoorOpen, History, Megaphone, Pencil, UserPlus } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { CardHead, ConfirmButton, EmptyState, Pill } from "@/components/admin/ui";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { PaidButton, StayPills, TenantCell } from "@/components/manage/parts";
import { RoomDialog } from "@/components/manage/room-dialog";
import { NoticeDialog, TenantDialog, VacateDialog } from "@/components/manage/tenant-dialogs";
import { InviteLink } from "@/components/manage/tenant-extras";
import { END_REASON_LABEL, ListingPill, RentPill, Screen, SpacePill, Table, Toolbar, TYPE_LABEL, dateIN, floorLabel, monthShort, ordinal, rupees, sizeLabel, td } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { DAY_MS, MAX_TENANTS_PER_BUILDING, TENANT_LIMIT_MESSAGE, type Tenancy, dueFor, isEmpty, isFull, isPaid, isPg, occupied, payState, rentDueDay, tenancyMonths, tenantsInBuilding, toLetCount, unitName } from "@/lib/manage/models";
import { type SpaceView, type UnitView, findUnit, oldestUnpaid } from "@/lib/manage/views";

export default function Room() {
  const { id } = useParams<{ id: string }>();
  const { data } = useManage();
  const u = data ? findUnit(data, id) : null;
  return (
    <Screen title={u ? unitName(u.unit) : "Room"} description={u ? `${u.building.name}, ${floorLabel(u.unit.floor).toLowerCase()}` : undefined}>
      {() => (u ? <RoomView u={u} /> : <EmptyState title="Room not found">It may have been removed. Open the property to see its rooms.</EmptyState>)}
    </Screen>
  );
}

type Open = { kind: "tenant"; bedKey: string; tenancy?: Tenancy } | { kind: "vacate"; tenancy: Tenancy } | { kind: "notice"; tenancy: Tenancy } | { kind: "room" } | null;

function RoomView({ u }: { u: UnitView }) {
  const router = useRouter();
  const { repo, owns, data } = useManage();
  const { busy, run } = useManageAction();
  const [open, setOpen] = useState<Open>(null);
  const { unit, building } = u;
  const mine = owns(building);
  // A property holds up to 100 current tenants: past that, a vacant space can't take one.
  const propertyFull = !!data && tenantsInBuilding(data.units.map((x) => x.unit), building.id) >= MAX_TENANTS_PER_BUILDING;

  const remove = async () => {
    if (await run(() => repo.deleteUnit(unit.id), `${unitName(unit)} deleted.`)) router.replace(`/manage/properties/${building.id}`);
  };

  return (
    <>
      <Toolbar>
        <Link href={`/manage/properties/${building.id}`} className="flex items-center gap-1.5 text-sm font-bold"><ArrowLeft className="size-4" aria-hidden /> {building.name}</Link>
        <Button size="sm" variant="neutral" onClick={() => setOpen({ kind: "room" })}><Pencil aria-hidden /> Edit room</Button>
      </Toolbar>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <section className="admin-card rounded-2xl lg:col-span-2">
          <CardHead title={isPg(unit) ? "Beds" : "Tenant"} icon={BedDouble} right={<span className="text-xs text-muted-2">{u.spaces.filter((s) => s.status === "occupied").length} of {u.spaces.length} occupied</span>} />
          {propertyFull && !isFull(unit) && <p className="border-b border-ink/[0.07] bg-warn-bg px-5 py-2.5 text-xs font-semibold text-warn">{TENANT_LIMIT_MESSAGE} Record a move-out before adding another.</p>}
          <ul className="divide-y divide-ink/[0.07]">
            {u.spaces.map((s) => <Space key={s.key} u={u} s={s} setOpen={setOpen} propertyFull={propertyFull} />)}
          </ul>
        </section>

        <div className="space-y-4">
          <section className="admin-card rounded-2xl">
            <CardHead title="About" icon={DoorOpen} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-sm">
              {[
                ["Type", TYPE_LABEL[unit.type]],
                [isPg(unit) ? "Sharing" : "Size", sizeLabel(unit.size)],
                [isPg(unit) ? "Rent per bed" : "Rent", rupees(unit.rent)],
                ["Deposit", unit.deposit ? rupees(unit.deposit) : "Not set"],
                ["Floor", floorLabel(unit.floor)],
                ["Property", building.name],
              ].map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-muted-2">{k}</dt>
                  <dd className="truncate font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            {/* Out of the way, and saying why it can't be used yet. */}
            {mine && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.07] px-4 py-3">
                <span className="min-w-0 flex-1 basis-40 text-xs text-muted-2">
                  {isEmpty(unit) ? "Deleting removes the room and its listing. Past tenants’ records are kept." : "To delete this room, record every tenant’s move-out first."}
                </span>
                <ConfirmButton size="xs" confirmText="Yes, delete it" disabled={busy || !isEmpty(unit)} onConfirm={() => void remove()}>Delete room</ConfirmButton>
              </div>
            )}
          </section>
          <Online u={u} />
        </div>
      </div>

      {u.past.length > 0 && (
        <section className="admin-card mt-4 rounded-2xl">
          <CardHead title="Past tenants" icon={History} />
          <Table head={["Tenant", "Stayed", "Why they left", "Rent received"]} min="36rem">
            {u.past.map((t) => (
              <tr key={t.id}>
                <td className={td("first")}>
                  <TenantCell t={t} />
                </td>
                <td className={`${td()} whitespace-nowrap`}>
                  {dateIN(t.joinedAt)} to {t.leftAt ? dateIN(t.leftAt) : "unknown"}
                  {isPg(unit) && <span className="block text-xs text-muted-2">Bed {t.bed}</span>}
                </td>
                <td className={td()}>{t.endReason ? END_REASON_LABEL[t.endReason] : <span className="text-muted-2">Not recorded</span>}</td>
                <td className={`${td("last")} font-semibold whitespace-nowrap tabular-nums`}>{rupees(Object.values(t.payments).reduce((a, b) => a + b, 0))}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}

      {open?.kind === "room" && <RoomDialog building={building} unit={unit} onClose={() => setOpen(null)} />}
      {open?.kind === "tenant" && <TenantDialog view={u} bedKey={open.bedKey} tenancy={open.tenancy} onClose={() => setOpen(null)} />}
      {open?.kind === "vacate" && <VacateDialog view={u} tenancy={open.tenancy} onClose={() => setOpen(null)} />}
      {open?.kind === "notice" && <NoticeDialog view={u} tenancy={open.tenancy} onClose={() => setOpen(null)} />}
    </>
  );
}

/** One bed (or the whole flat): who is in it, what they owe, and everything that can be done with it. */
function Space({ u, s, setOpen, propertyFull }: { u: UnitView; s: SpaceView; setOpen: (o: Open) => void; propertyFull: boolean }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const { unit } = u;
  const b = unit.beds[s.key];
  const t = s.tenancy;
  const canList = u.building.photoUrls.length >= 3 && !u.listing?.adminBlocked;

  if (!t) {
    // An occupied space whose tenant record is gone can only be freed.
    const lost = b && occupied(b) ? b.tenancyId : null;
    return (
      <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-sm font-bold">{s.name}</span>
          {lost ? <Pill tone="red">Tenant record missing</Pill> : <SpacePill status={s.status} />}
          {!lost && b?.toLet && s.status === "vacant" && <Pill tone="amber">Listing not live</Pill>}
        </span>
        <span className="flex flex-wrap gap-2">
          {lost ? (
            <Button size="sm" variant="neutral" loading={busy} onClick={() => void run(() => repo.freeMissingSpace(unit.id, s.key, lost), `${s.name} is vacant again.`)}>Mark vacant</Button>
          ) : (
            <>
              {s.status === "toLet" ? (
                <Button size="sm" variant="ghost" loading={busy} onClick={() => void run(() => repo.stopToLet(unit.id, s.key), `${s.name} is offline.`)}>Take offline</Button>
              ) : (
                <Button size="sm" variant="neutral" loading={busy} disabled={!canList} title={canList ? undefined : "The property needs 3 photos, and the listing must not be blocked."} onClick={() => void run(() => repo.makeToLet(unit.id, s.key), `${s.name} is online for 15 days.`)}>
                  <Megaphone aria-hidden /> Put online
                </Button>
              )}
              <Button size="sm" disabled={propertyFull} title={propertyFull ? TENANT_LIMIT_MESSAGE : undefined} onClick={() => setOpen({ kind: "tenant", bedKey: s.key })}><UserPlus aria-hidden /> Add tenant</Button>
            </>
          )}
        </span>
      </li>
    );
  }

  const month = oldestUnpaid(t, now);
  const n = t.notice;
  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 text-sm">
          <span className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-muted-2">{s.name}</span>
            <RentPill t={t} now={now} />
            <StayPills t={t} now={now} />
            {b?.toLet && <Pill tone="blue">Listed from move-out</Pill>}
          </span>
          <TenantCell t={t} />
          <span className="mt-1.5 block empty:hidden"><InviteLink t={t} /></span>
        </div>
        <div className="text-sm whitespace-nowrap sm:text-right">
          <span className="block font-semibold tabular-nums">{rupees(t.rent)} a month</span>
          <span className="block text-xs text-muted-2">due on the {ordinal(rentDueDay(t))} · since {dateIN(t.joinedAt)}</span>
          {t.deposit > 0 && <span className="block text-xs text-muted-2">deposit {rupees(t.deposit)}</span>}
        </div>
      </div>

      {n && (
        <p className="admin-well flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-3 py-2 text-sm">
          <span className="w-full min-w-0 sm:w-auto sm:flex-1">
            {n.byTenant ? "The tenant said they are" : "You recorded they are"} leaving on <strong>{dateIN(n.date)}</strong>
            {n.confirmed ? "." : ". Agree to the date, or change it."}
          </span>
          {!n.confirmed && <Button size="xs" loading={busy} onClick={() => void run(() => repo.confirmNotice(t), "Move-out date confirmed.")}>Confirm date</Button>}
          {!b?.toLet && n.date + DAY_MS > now && (
            <Button size="xs" variant="soft" loading={busy} disabled={!canList} onClick={() => void run(() => repo.listFromMoveOut(t), `Online now, available from ${dateIN(n.date)}.`)}>List from that date</Button>
          )}
          {b?.toLet && <Button size="xs" variant="ghost" loading={busy} onClick={() => void run(() => repo.stopToLet(unit.id, s.key), "No longer listed ahead.")}>Stop listing</Button>}
          <Button size="xs" variant="ghost" loading={busy} onClick={() => void run(() => repo.cancelNotice(t), `${t.name} is staying.`)}>They’re staying</Button>
        </p>
      )}

      {/* Rent first; the move-out steps last, so the one that ends a stay is never the first thing under the thumb. Two to a row on a phone. */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center [&>*]:max-sm:w-full">
        {month && <PaidButton t={t} month={month} />}
        <Button size="sm" variant="neutral" onClick={() => setOpen({ kind: "tenant", bedKey: s.key, tenancy: t })}>Edit tenant</Button>
        <Button size="sm" variant="neutral" onClick={() => setOpen({ kind: "notice", tenancy: t })}>{n ? "Change move-out date" : "Move-out notice"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen({ kind: "vacate", tenancy: t })}>Record move-out</Button>
      </div>

      <details className="group text-sm">
        <summary className="cursor-pointer text-xs font-bold text-brand-dark select-none">Rent, month by month</summary>
        <ul className="mt-2 divide-y divide-ink/[0.07] rounded-xl border border-ink/[0.07] bg-white/50">
          {tenancyMonths(t, now).map((m) => {
            const state = payState(t, m);
            const paid = isPaid(t, m);
            return (
              <li key={m} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                <span className="min-w-0">
                  <span className="font-semibold">{monthShort(m)}</span>
                  <span className="ml-2 tabular-nums text-muted-2">{rupees(paid ? t.payments[m] : dueFor(t, m))}</span>
                  {paid && t.paidOn[m] !== undefined && <span className="ml-2 text-xs text-muted-2">on {dateIN(t.paidOn[m])}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <Pill tone={state === "pending" ? "red" : state === "late" ? "amber" : "green"}>{state === "pending" ? "Unpaid" : state === "late" ? "Paid late" : state === "onTime" ? "Paid on time" : "Paid"}</Pill>
                  <PaidButton t={t} month={m} paid={paid} />
                </span>
              </li>
            );
          })}
        </ul>
      </details>
    </li>
  );
}

/** Where the room stands on EasyStay, and the switches for it. */
function Online({ u }: { u: UnitView }) {
  const { repo, now, owns } = useManage();
  const { busy, run } = useManageAction();
  const { unit, listing, building } = u;
  const offered = toLetCount(unit);
  const vacant = Object.values(unit.beds).filter((b) => !occupied(b)).length;
  const live = listing?.status === "ACTIVE";
  const blocked = listing?.adminBlocked ?? false;
  const photosShort = building.photoUrls.length < 3;
  const daysLeft = listing ? Math.max(0, Math.ceil((listing.expiresAt - now) / DAY_MS)) : 0;
  const canShow = vacant > 0 || offered > 0 || (isFull(unit) && building.showWhenFull);

  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="On EasyStay" icon={Megaphone} right={<ListingPill listing={listing} />} />
      <div className="space-y-3 p-4 text-sm">
        {blocked ? (
          <p className="font-semibold text-brand-dark">{listing?.adminBlockReason || "EasyStay has blocked this listing."} It can’t go online until that is lifted.</p>
        ) : live && listing ? (
          <p>
            Shown until <strong>{dateIN(listing.expiresAt)}</strong> ({daysLeft === 0 ? "ends today" : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`}), with {offered === 0 ? "no space on offer (marked Full)" : `${offered} ${offered === 1 ? "space" : "spaces"} on offer`}.
          </p>
        ) : listing?.status === "EXPIRED" ? (
          <p>Its 15 days ran out on {dateIN(listing.expiresAt)}. Relist it to show it again.</p>
        ) : (
          <p className="text-muted-2">{vacant > 0 ? "Not online. Put a vacant space online and it shows for 15 days, with the property’s photos and details." : "Not online. A room goes online when it has a vacant space to offer."}</p>
        )}
        {listing && (
          <p className="text-xs text-muted-2">
            {listing.totalViews} {listing.totalViews === 1 ? "view" : "views"} in all, {listing.periodViews} in this period.
            {live && <> <Link href={`/properties/${listing.id}`} target="_blank" className="font-bold">See the listing</Link></>}
          </p>
        )}
        {photosShort && !blocked && (
          <p className="rounded-xl bg-warn-bg px-3 py-2 text-xs font-semibold text-warn">
            The property needs 3 photos before a room can go online. {owns(building) ? <Link href={`/manage/properties/${building.id}/edit`} className="font-bold">Add photos</Link> : "Ask the owner to add them."}
          </p>
        )}
        {!blocked && (
          <div className="flex flex-wrap gap-2">
            {!live && canShow && (
              <Button size="sm" loading={busy} disabled={photosShort} onClick={() => void run(() => repo.relist(unit.id), `${unitName(unit)} is online for 15 days.`)}>
                {listing?.status === "EXPIRED" ? "Relist for 15 days" : vacant > 0 || offered > 0 ? "Put online" : "Show online as Full"}
              </Button>
            )}
            {live && <Button size="sm" variant="neutral" loading={busy} disabled={photosShort} onClick={() => void run(() => repo.relist(unit.id), "Showing for 15 more days from today.")}>Renew 15 days</Button>}
            {live && vacant > offered && <Button size="sm" variant="soft" loading={busy} onClick={() => void run(() => repo.makeToLet(unit.id), "Every vacant space is on offer.")}>Offer all vacant</Button>}
            {offered > 0 && <Button size="sm" variant="ghost" loading={busy} onClick={() => void run(() => repo.stopToLet(unit.id), `${unitName(unit)} is offline.`)}>Take offline</Button>}
          </div>
        )}
      </div>
    </section>
  );
}
