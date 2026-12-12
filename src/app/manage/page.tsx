"use client";

import { BedDouble, Building2, DoorOpen, IndianRupee, Plus, UsersRound } from "lucide-react";
import Link from "next/link";
import { type Stat, StatGrid } from "@/components/admin/overview/stat-cards";
import { CardHead, EmptyState } from "@/components/admin/ui";
import { ManagingFor } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { AttentionList, Occupancy, PaidButton } from "@/components/manage/parts";
import { TrialBanner } from "@/components/manage/plan-gate";
import { KIND_LABEL, RentPill, RoomLink, Screen, rupees, rupeesShort } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { complaintWaiting, visitNeedsAnswer } from "@/lib/manage/community";
import { isActive, isEmpty, isFull, monthKey, monthLabel, rentDueDay, unpaidMonths } from "@/lib/manage/models";
import { type Dashboard, amountOwed, attention, buildingStats, findUnit, oldestUnpaid } from "@/lib/manage/views";

/* The colours the admin console uses for the same ideas: green is good, red needs action. */
const C = { good: "var(--color-ok)", online: "var(--color-info)", idle: "var(--color-pause)", due: "var(--color-star)", late: "var(--color-brand)" };

export default function ManageOverview() {
  return (
    <Screen title="Your properties today" description="Rooms, tenants and rent across everything you manage.">
      {(d) => <Overview d={d} />}
    </Screen>
  );
}

function Overview({ d }: { d: Dashboard }) {
  const { now, rentToConfirm, complaints, visits, isOwner } = useManage();
  if (d.buildings.length === 0) {
    return !isOwner ? (
      <EmptyState title="No properties to manage">The places you look after show here once their owner’s invite is accepted.</EmptyState>
    ) : (
      <EmptyState title="Add your first property">
        Start with the PG or building, then add its rooms and tenants. Rent, move-outs and To-Let listings follow from there.
        <span className="mt-5 flex justify-center">
          <ButtonLink href="/manage/properties/new" size="sm"><Plus aria-hidden /> Add a property</ButtonLink>
        </span>
      </EmptyState>
    );
  }

  const current = d.tenancies.filter(isActive);
  const unpaid = current.filter((t) => unpaidMonths(t, now).length > 0);
  const full = d.units.filter((u) => isFull(u.unit)).length;
  const empty = d.units.filter((u) => isEmpty(u.unit)).length;
  const { rent } = d;

  const stats: Stat[] = [
    {
      href: "/manage/rooms",
      label: "Occupancy",
      icon: BedDouble,
      total: d.spaces.length,
      slices: [
        { label: "Occupied", value: d.occupied, color: C.good },
        { label: "To-Let online", value: d.toLet, color: C.online },
        { label: "Vacant", value: d.vacant - d.toLet, color: C.idle },
      ],
    },
    {
      href: "/manage/rent",
      label: `Rent, ${monthLabel(monthKey(now)).split(" ")[0]}`,
      icon: IndianRupee,
      total: rent.collected + rent.pending + rent.overdue,
      format: rupeesShort,
      slices: [
        { label: "Collected", value: rent.collected, color: C.good },
        { label: "Due now", value: rent.pending, color: C.due },
        { label: "Earlier months", value: rent.overdue, color: C.late },
      ],
    },
    {
      href: "/manage/tenants",
      label: "Tenants",
      icon: UsersRound,
      total: current.length,
      slices: [
        { label: "Paid up", value: current.length - unpaid.length, color: C.good },
        { label: "Rent unpaid", value: unpaid.length, color: C.late },
      ],
    },
    {
      href: "/manage/properties",
      label: "Rooms & flats",
      icon: DoorOpen,
      total: d.units.length,
      slices: [
        { label: "Full", value: full, color: C.good },
        { label: "Part filled", value: d.units.length - full - empty, color: C.due },
        { label: "Empty", value: empty, color: C.idle },
      ],
    },
  ];

  const a = attention(d, now);
  const toCollect = [...unpaid].sort((x, y) => unpaidMonths(y, now).length - unpaidMonths(x, now).length || rentDueDay(x) - rentDueDay(y));

  return (
    <>
      <TrialBanner />
      <StatGrid stats={stats} compactWhenNarrow />

      {/* What to act on first. On a phone: to-do, rent, properties. On a wide screen rent runs down the right. */}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <AttentionList
          className="lg:col-start-1"
          items={[
            { key: "upi", count: rentToConfirm.length, label: "Rent reported paid by UPI", hint: isOwner ? "Check your bank for the reference, then mark it received or not." : "Once the owner has seen the money arrive, mark it received or not.", href: "/manage/rent", urgent: true },
            { key: "complaints", count: complaints.filter(complaintWaiting).length, label: "Complaints waiting for you", hint: "A tenant raised one or wrote back. Reply, or mark it resolved.", href: "/manage/complaints", urgent: true },
            { key: "visits", count: visits.filter((v) => visitNeedsAnswer(v, now)).length, label: "Visit requests to answer", hint: "Someone asked to see a place. Accept, or suggest another time.", href: "/manage/visits", urgent: true },
            { key: "overdue", count: a.overdueRent, label: "Rent overdue", hint: "Past the due day, or unpaid from an earlier month.", href: "/manage/tenants?view=due", urgent: true },
            { key: "passed", count: a.moveOutsPassed, label: "Move-out day has passed", hint: "Record the move-out, or change the date if they are staying on.", href: "/manage/tenants?view=notice", urgent: true },
            { key: "confirm", count: a.noticesToConfirm, label: "Move-out dates to confirm", hint: "A tenant told you when they are leaving. Agree to the date or change it.", href: "/manage/tenants?view=notice", urgent: true },
            { key: "soon", count: a.leavingSoon, label: "Leaving within 7 days", hint: "Line up the next tenant: list the bed from the move-out date.", href: "/manage/tenants?view=notice" },
            { key: "expired", count: a.expiredListings, label: "Listings that ran out", hint: "A listing shows for 15 days. Relist the room to show it again.", href: "/manage/rooms?view=expired" },
            { key: "vacant", count: a.vacantOffline, label: "Vacant, not online", hint: "Free beds and flats nobody can find on EasyStay yet.", href: "/manage/rooms?view=vacant" },
          ]}
        />

        <section className="admin-card overflow-hidden rounded-2xl lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <CardHead title="Rent to collect" icon={IndianRupee} right={toCollect.length > 5 ? <Link href="/manage/rent" className="text-sm font-bold">All {toCollect.length}</Link> : undefined} />
          {toCollect.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-2">{current.length === 0 ? "Rent shows here once you add tenants." : "Everyone is paid up."}</p>
          ) : (
            <ul className="divide-y divide-ink/[0.07]">
              {toCollect.slice(0, 5).map((t) => {
                const u = findUnit(d, t.unitId);
                const month = oldestUnpaid(t, now);
                return (
                  <li key={t.id} className="space-y-2 px-5 py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{t.name}</span>
                        <span className="block truncate text-xs text-muted-2">{u ? <RoomLink u={u} /> : "Room removed"}</span>
                      </span>
                      <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(amountOwed(t, now))}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <RentPill t={t} now={now} />
                      {month && <PaidButton t={t} month={month} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="admin-card overflow-hidden rounded-2xl lg:col-start-1 lg:row-start-2">
          <CardHead title="Properties" icon={Building2} right={isOwner ? <Link href="/manage/properties/new" className="text-sm font-bold">Add property</Link> : undefined} />
          {/* Laid out by the card's own width: it is narrow on a phone and again beside the rent column on a small laptop. */}
          <ul className="@container divide-y divide-ink/[0.07]">
            {d.buildings.map((b) => {
              const s = buildingStats(b, now);
              return (
                <li key={b.building.id}>
                  <Link href={`/manage/properties/${b.building.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3.5 text-ink no-underline hover:bg-white/50 hover:text-ink @lg:grid-cols-[minmax(0,1fr)_auto_auto]">
                    <span className="col-span-2 min-w-0 @lg:col-span-1">
                      <span className="block truncate font-bold">{b.building.name}</span>
                      <span className="block truncate text-xs text-muted-2">
                        {KIND_LABEL[b.building.kind]} · {b.building.location.locality} · {s.units} {b.building.kind === "FLATS" ? "units" : s.units === 1 ? "room" : "rooms"}
                      </span>
                      <ManagingFor building={b.building} className="block truncate text-xs font-semibold text-brand-dark" />
                    </span>
                    <Occupancy occupied={s.occupied} spaces={s.spaces} />
                    <span className="text-right text-xs whitespace-nowrap @lg:w-36">
                      {s.unpaidTenants > 0 ? (
                        <span className="font-semibold text-brand-dark">{rupees(s.unpaidAmount)} unpaid</span>
                      ) : s.occupied > 0 ? (
                        <span className="font-semibold text-ok">Rent all paid</span>
                      ) : (
                        <span className="text-muted-2">No tenants yet</span>
                      )}
                      <span className="block text-muted-2">{s.toLet > 0 ? `${s.toLet} online` : s.vacant > 0 ? `${s.vacant} vacant` : "Full"}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}
