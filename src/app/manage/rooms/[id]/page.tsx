"use client";

import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import { ArrowLeft, BedDouble, DoorOpen, History, Megaphone, Pencil, UserPlus } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { CardHead, ConfirmButton, EmptyState, Pill } from "@/components/admin/ui";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { PaidButton, StayPills, TenantCell, useNamedAction } from "@/components/manage/parts";
import { RoomDialog } from "@/components/manage/room-dialog";
import { NoticeDialog, TenantDialog, VacateDialog } from "@/components/manage/tenant-dialogs";
import { InviteLink } from "@/components/manage/tenant-extras";
import { END_REASON_LABEL, ListingPill, RentPill, Screen, SpacePill, Table, Toolbar, TYPE_LABEL, dateIN, floorLabel, monthShort, ordinal, rupees, sizeLabel, td, useWide } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { DAY_MS, MAX_TENANTS_PER_BUILDING, TENANT_LIMIT_MESSAGE, type Tenancy, dueFor, isEmpty, isFull, isPaid, isPg, occupied, payState, rentDueDay, tenancyMonths, tenantsInBuilding, toLetCount, unitName } from "@/lib/manage/models";
import { type SpaceView, type UnitView, findUnit, oldestUnpaid } from "@/lib/manage/views";

export default function Room() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, repo } = useManage();
  const { busy: deleting, run } = useManageAction();
  const u = data ? findUnit(data, id) : null;
  // Set as the delete starts: the room leaves the live data before the property's page has opened,
  // and "Room not found" must not show for a room the owner has just deleted.
  const [gone, setGone] = useState(false);
  const remove = async (v: UnitView) => {
    setGone(true);
    if (await run(() => repo.deleteUnit(v.unit.id), `${unitName(v.unit)} deleted.`)) router.replace(`/manage/properties/${v.building.id}`);
    else setGone(false);
  };
  return (
    <Screen title={u ? unitName(u.unit) : "Room"} description={u ? `${u.building.name}, ${floorLabel(u.unit.floor).toLowerCase()}` : undefined}>
      {() => (u ? <RoomView u={u} deleting={deleting} onDelete={() => void remove(u)} /> : gone ? null : <EmptyState title="Room not found">It may have been removed. Open the property to see its rooms.</EmptyState>)}
    </Screen>
  );
}

type Open = { kind: "tenant"; bedKey: string; tenancy?: Tenancy } | { kind: "vacate"; tenancy: Tenancy } | { kind: "notice"; tenancy: Tenancy } | { kind: "room" } | null;

function RoomView({ u, deleting, onDelete }: { u: UnitView; deleting: boolean; onDelete: () => void }) {
  const { owns, data } = useManage();
  const [open, setOpen] = useState<Open>(null);
  const { unit, building } = u;
  const mine = owns(building);
  // A property holds up to 100 current tenants: past that, a vacant space can't take one.
  const propertyFull = !!data && tenantsInBuilding(data.units.map((x) => x.unit), building.id) >= MAX_TENANTS_PER_BUILDING;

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
            {mine ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.07] px-4 py-3">
                <span className="min-w-0 flex-1 basis-40 text-xs text-muted-2">
                  {isEmpty(unit) ? "Deleting removes the room and its listing. Past tenants’ records are kept." : "To delete this room, record every tenant’s move-out first."}
                </span>
                <ConfirmButton size="xs" confirmText="Yes, delete it" disabled={deleting || !isEmpty(unit)} onConfirm={onDelete}>Delete room</ConfirmButton>
              </div>
            ) : (
              // A caretaker edits the room and its tenants; the rules keep deleting it for the owner.
              <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">Only the owner can delete this room.</p>
            )}
          </section>
          <Online u={u} />
        </div>
      </div>

      {u.past.length > 0 && <PastTenants u={u} />}

      {open?.kind === "room" && <RoomDialog building={building} unit={unit} onClose={() => setOpen(null)} />}
      {open?.kind === "tenant" && <TenantDialog view={u} bedKey={open.bedKey} tenancy={open.tenancy} onClose={() => setOpen(null)} />}
      {open?.kind === "vacate" && <VacateDialog view={u} tenancy={open.tenancy} onClose={() => setOpen(null)} />}
      {open?.kind === "notice" && <NoticeDialog view={u} tenancy={open.tenancy} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Everyone who has moved out of the room: a table where there is room for one, a list on a phone. */
function PastTenants({ u }: { u: UnitView }) {
  const [box, wide] = useWide(36);
  const pg = isPg(u.unit);
  const stayed = (t: Tenancy) => `${dateIN(t.joinedAt)} to ${t.leftAt ? dateIN(t.leftAt) : "unknown"}`;
  const received = (t: Tenancy) => rupees(Object.values(t.payments).reduce((a, b) => a + b, 0));
  const why = (t: Tenancy) => (t.endReason ? END_REASON_LABEL[t.endReason] : <span className="text-muted-2">Not recorded</span>);
  return (
    <section ref={box} className="admin-card mt-4 rounded-2xl">
      <CardHead title="Past tenants" icon={History} />
      {wide ? (
        <Table head={["Tenant", "Stayed", "Why they left", "Rent received"]} min="36rem">
          {u.past.map((t) => (
            <tr key={t.id}>
              <td className={td("first")}>
                <TenantCell t={t} />
              </td>
              <td className={`${td()} whitespace-nowrap`}>
                {stayed(t)}
                {pg && <span className="block text-xs text-muted-2">Bed {t.bed}</span>}
              </td>
              <td className={td()}>{why(t)}</td>
              <td className={`${td("last")} font-semibold whitespace-nowrap tabular-nums`}>{received(t)}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {u.past.map((t) => (
            <li key={t.id} className="px-4 py-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><TenantCell t={t} /></div>
                <span className="shrink-0 text-right">
                  <span className="block font-semibold whitespace-nowrap tabular-nums">{received(t)}</span>
                  <span className="block text-xs text-muted-2">rent received</span>
                </span>
              </div>
              <p className="mt-1.5 text-xs text-muted-2">{stayed(t)}{pg && ` · Bed ${t.bed}`}</p>
              <p className="text-xs"><span className="text-muted-2">Why they left: </span>{why(t)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One bed (or the whole flat): who is in it, what they owe, and everything that can be done with it. */
function Space({ u, s, setOpen, propertyFull }: { u: UnitView; s: SpaceView; setOpen: (o: Open) => void; propertyFull: boolean }) {
  const { repo, now } = useManage();
  // Which of the space's actions is running: only its button spins, the others wait.
  const { busy, doing, run } = useNamedAction<"free" | "offline" | "online" | "confirm" | "list" | "unlist" | "staying">();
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
            <Button size="sm" variant="neutral" loading={doing === "free"} disabled={busy} onClick={() => void run("free", () => repo.freeMissingSpace(unit.id, s.key, lost), `${s.name} is vacant again.`)}>Mark vacant</Button>
          ) : (
            <>
              {s.status === "toLet" ? (
                <Button size="sm" variant="ghost" loading={doing === "offline"} disabled={busy} onClick={() => void run("offline", () => repo.stopToLet(unit.id, s.key), `${s.name} is offline.`)}>Take offline</Button>
              ) : (
                <Button size="sm" variant="neutral" loading={doing === "online"} disabled={busy || !canList} title={canList ? undefined : "The property needs 3 photos, and the listing must not be blocked."} onClick={() => void run("online", () => repo.makeToLet(unit.id, s.key), `${s.name} is online.`)}>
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
          {!n.confirmed && <Button size="xs" loading={doing === "confirm"} disabled={busy} onClick={() => void run("confirm", () => repo.confirmNotice(t), "Move-out date confirmed.")}>Confirm date</Button>}
          {!b?.toLet && n.date + DAY_MS > now && (
            <Button size="xs" variant="soft" loading={doing === "list"} disabled={busy || !canList} onClick={() => void run("list", () => repo.listFromMoveOut(t), `Online now, available from ${dateIN(n.date)}.`)}>List from that date</Button>
          )}
          {b?.toLet && <Button size="xs" variant="ghost" loading={doing === "unlist"} disabled={busy} onClick={() => void run("unlist", () => repo.stopToLet(unit.id, s.key), "No longer listed ahead.")}>Stop listing</Button>}
          {/* Two steps: it throws away the move-out date, and a listing made for the space with it. */}
          <ConfirmButton size="xs" confirmText="Yes, cancel the move-out" disabled={busy} onConfirm={() => void run("staying", () => repo.cancelNotice(t), `${t.name} is staying.`)}>They’re staying</ConfirmButton>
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
  const { busy, doing, run } = useNamedAction<"relist" | "offer" | "offline">();
  const { unit, listing, building } = u;
  const offered = toLetCount(unit);
  const vacant = Object.values(unit.beds).filter((b) => !occupied(b)).length;
  const live = listing?.status === "ACTIVE";
  const blocked = listing?.adminBlocked ?? false;
  const photosShort = building.photoUrls.length < 3;
  /** Only a listing posted from the app has an end date. */
  const ends = listing && listing.expiresAt > 0 && listing.expiresAt < NO_EXPIRY_MS;
  const daysLeft = ends ? Math.max(0, Math.ceil((listing.expiresAt - now) / DAY_MS)) : 0;
  const canShow = vacant > 0 || offered > 0 || (isFull(unit) && building.showWhenFull);

  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="On EasyStay" icon={Megaphone} right={<ListingPill listing={listing} />} />
      <div className="space-y-3 p-4 text-sm">
        {blocked ? (
          <p className="font-semibold text-brand-dark">{listing?.adminBlockReason || "EasyStay has blocked this listing."} It can’t go online until that is lifted.</p>
        ) : live && listing ? (
          <p>
            {ends ? <>Shown until <strong>{dateIN(listing.expiresAt)}</strong> ({daysLeft === 0 ? "ends today" : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`})</> : "Shown until you take it offline"}, with {offered === 0 ? "no space on offer (marked Full)" : `${offered} ${offered === 1 ? "space" : "spaces"} on offer`}.
          </p>
        ) : listing?.status === "EXPIRED" ? (
          <p>It ran out on {dateIN(listing.expiresAt)}. Relist it to show it again.</p>
        ) : (
          <p className="text-muted-2">{vacant > 0 ? "Not online. Put a vacant space online and it shows until you take it offline, with the property’s photos and details." : "Not online. A room goes online when it has a vacant space to offer."}</p>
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
              <Button size="sm" loading={doing === "relist"} disabled={busy || photosShort} onClick={() => void run("relist", () => repo.relist(unit.id), `${unitName(unit)} is online.`)}>
                {listing?.status === "EXPIRED" ? "Relist" : vacant > 0 || offered > 0 ? "Put online" : "Show online as Full"}
              </Button>
            )}
            {live && ends && <Button size="sm" variant="neutral" loading={doing === "relist"} disabled={busy || photosShort} onClick={() => void run("relist", () => repo.relist(unit.id), "It now stays online until you take it offline.")}>Remove end date</Button>}
            {live && vacant > offered && <Button size="sm" variant="soft" loading={doing === "offer"} disabled={busy} onClick={() => void run("offer", () => repo.makeToLet(unit.id), "Every vacant space is on offer.")}>Offer all vacant</Button>}
            {offered > 0 && <Button size="sm" variant="ghost" loading={doing === "offline"} disabled={busy} onClick={() => void run("offline", () => repo.stopToLet(unit.id), `${unitName(unit)} is offline.`)}>Take offline</Button>}
          </div>
        )}
      </div>
    </section>
  );
}
