"use client";

import { ChevronLeft, ChevronRight, CircleCheck, Clock } from "lucide-react";
import { useState } from "react";
import { CardHead, EmptyState, Pill, field } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { PaidButton, TenantCell } from "@/components/manage/parts";
import { RemindAllButton, RentToConfirmCard } from "@/components/manage/rent-extras";
import { RoomLink, Screen, Table, Toolbar, dateIN, ordinal, rupees, td } from "@/components/manage/ui";
import { ButtonLink } from "@/components/ui/button";
import { type Tenancy, WHOLE_UNIT, daysOverdue, dueFor, isActive, monthKey, monthLabel, nextMonth, payState, previousMonth, rentDueDay, tenancyMonths } from "@/lib/manage/models";
import { type Dashboard, findUnit, monthRent } from "@/lib/manage/views";

export default function Rent() {
  return (
    <Screen title="Rent" description="Who has paid and who hasn’t, month by month.">
      {(d) => <Month d={d} />}
    </Screen>
  );
}

const arrow = "flex size-9 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";

function Month({ d }: { d: Dashboard }) {
  const { now } = useManage();
  const thisMonth = monthKey(now);
  const [month, setMonth] = useState(thisMonth);
  const [building, setBuilding] = useState("");

  if (d.tenancies.length === 0) {
    return (
      <EmptyState title="No rent to track yet">
        Add tenants to their beds and each month’s rent shows here, due on the day you set.
        <span className="mt-5 flex justify-center">
          <ButtonLink href="/manage/rooms" size="sm">Go to rooms</ButtonLink>
        </span>
      </EmptyState>
    );
  }

  // Rent is tracked from the month the first tenant was added.
  const first = d.tenancies.flatMap((t) => tenancyMonths(t, now)).reduce((a, b) => (a < b ? a : b), thisMonth);
  const m = monthRent(d.tenancies, month, now, building || undefined);
  const share = m.expected ? Math.round((m.collected / m.expected) * 100) : 0;

  const where = (t: Tenancy) => {
    const u = findUnit(d, t.unitId);
    return u ? <><RoomLink u={u} />{t.bed !== WHOLE_UNIT && <span className="block text-xs text-muted-2">Bed {t.bed}</span>}</> : <span className="text-muted-2">Room removed</span>;
  };
  const lateness = (t: Tenancy) => {
    const late = daysOverdue(t, month, now);
    return late > 0 ? <Pill tone="red">{late} {late === 1 ? "day" : "days"} late</Pill> : <Pill tone="amber">Due on the {ordinal(rentDueDay(t))}</Pill>;
  };
  const paidHow = (t: Tenancy) => {
    const s = payState(t, month);
    return <Pill tone={s === "late" ? "amber" : "green"}>{s === "late" ? "Paid late" : s === "onTime" ? "Paid on time" : "Paid"}</Pill>;
  };

  return (
    <>
      <Toolbar>
        <div className="admin-card flex items-center gap-1 rounded-full p-1">
          <button type="button" className={arrow} disabled={month <= first} onClick={() => setMonth(previousMonth(month))}>
            <ChevronLeft className="size-4" aria-hidden />
            <span className="sr-only">Previous month</span>
          </button>
          <span className="min-w-36 text-center text-sm font-bold" aria-live="polite">{monthLabel(month)}</span>
          <button type="button" className={arrow} disabled={month >= thisMonth} onClick={() => setMonth(nextMonth(month))}>
            <ChevronRight className="size-4" aria-hidden />
            <span className="sr-only">Next month</span>
          </button>
        </div>
        {d.buildings.length > 1 && (
          <select aria-label="Property" className={`${field} sm:w-52`} value={building} onChange={(e) => setBuilding(e.target.value)}>
            <option value="">All properties</option>
            {d.buildings.map((b) => <option key={b.building.id} value={b.building.id}>{b.building.name}</option>)}
          </select>
        )}
      </Toolbar>

      <RentToConfirmCard d={d} />

      <section className="admin-card mb-4 rounded-2xl p-5">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-2">Collected</dt>
            <dd className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums text-ok">{rupees(m.collected)}</dd>
            <dd className="text-xs text-muted-2">from {m.paid.length} {m.paid.length === 1 ? "tenant" : "tenants"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-2">Still to collect</dt>
            <dd className={`text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums ${m.pendingAmount > 0 ? "text-brand" : "text-ink"}`}>{rupees(m.pendingAmount)}</dd>
            <dd className="text-xs text-muted-2">
              {m.pending.length === 0 ? "nobody owes this month" : `${m.pending.length} ${m.pending.length === 1 ? "tenant" : "tenants"} in ${m.roomsWithDues} ${m.roomsWithDues === 1 ? "room" : "rooms"}`}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-2">Expected for {monthLabel(month).split(" ")[0]}</dt>
            <dd className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">{rupees(m.expected)}</dd>
            <dd className="text-xs text-muted-2">rent plus electricity shares</dd>
          </div>
        </dl>
        <div className="mt-4 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.08]" role="img" aria-label={`${share}% of the month’s rent collected`}>
            <div className="h-full rounded-full bg-ok motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${Math.min(100, share)}%` }} />
          </div>
          <span className="text-xs font-semibold tabular-nums">{share}%</span>
        </div>
      </section>

      <section className="admin-card mb-4 rounded-2xl">
        <CardHead
          title="Not paid yet"
          icon={Clock}
          right={
            <span className="flex items-center gap-3">
              {month === thisMonth && !building && <RemindAllButton pending={m.pending.length} />}
              <span className="text-xs text-muted-2">{m.pending.length}</span>
            </span>
          }
        />
        {m.pending.length === 0 ? (
          <p className="flex items-center justify-center gap-2 px-5 py-8 text-sm font-semibold text-ok"><CircleCheck className="size-4" aria-hidden /> {m.expected > 0 ? "Everyone has paid this month." : "No rent was tracked this month."}</p>
        ) : (
          <>
            <div className="hidden md:block">
              <Table head={["Tenant", "Where", "Amount", "Due", ""]} min="44rem">
                {m.pending.map((t) => (
                  <tr key={t.id}>
                    <td className={td("first")}><TenantCell t={t} /></td>
                    <td className={td()}>{where(t)}</td>
                    <td className={`${td()} whitespace-nowrap`}>
                      <span className="block font-semibold tabular-nums">{rupees(dueFor(t, month))}</span>
                      {(t.electricity[month] ?? 0) > 0 && <span className="block text-xs text-muted-2">incl. {rupees(t.electricity[month])} electricity</span>}
                    </td>
                    <td className={td()}>{lateness(t)}</td>
                    <td className={`${td("last")} text-right`}><PaidButton t={t} month={month} /></td>
                  </tr>
                ))}
              </Table>
            </div>
            <ul className="divide-y divide-ink/[0.07] md:hidden">
              {m.pending.map((t) => (
                <li key={t.id} className="space-y-2 px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><TenantCell t={t} /></div>
                    <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(dueFor(t, month))}</span>
                  </div>
                  <div>{where(t)}</div>
                  <div className="flex flex-wrap items-center justify-between gap-2">{lateness(t)}<PaidButton t={t} month={month} /></div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {m.paid.length > 0 && (
        <section className="admin-card rounded-2xl">
          <CardHead title="Paid" icon={CircleCheck} tint="#16803c" right={<span className="text-xs text-muted-2">{m.paid.length}</span>} />
          <div className="hidden md:block">
            <Table head={["Tenant", "Where", "Amount", "Paid", ""]} min="44rem">
              {m.paid.map((t) => (
                <tr key={t.id}>
                  <td className={td("first")}><TenantCell t={t} /></td>
                  <td className={td()}>{where(t)}</td>
                  <td className={`${td()} font-semibold whitespace-nowrap tabular-nums`}>{rupees(t.payments[month])}</td>
                  <td className={td()}>
                    {paidHow(t)}
                    {t.paidOn[month] !== undefined && <span className="mt-1 block text-xs text-muted-2">marked on {dateIN(t.paidOn[month])}</span>}
                  </td>
                  <td className={`${td("last")} text-right`}>{isActive(t) && <PaidButton t={t} month={month} paid />}</td>
                </tr>
              ))}
            </Table>
          </div>
          <ul className="divide-y divide-ink/[0.07] md:hidden">
            {m.paid.map((t) => (
              <li key={t.id} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><TenantCell t={t} /></div>
                  <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(t.payments[month])}</span>
                </div>
                <div>{where(t)}</div>
                <div className="flex flex-wrap items-center justify-between gap-2">{paidHow(t)}{isActive(t) && <PaidButton t={t} month={month} paid />}</div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
