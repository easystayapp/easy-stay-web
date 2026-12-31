"use client";

import { ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Clock, Search, X } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, EmptyState, Pill, field } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { ElectricityOwed, PaidButton, TenantCell } from "@/components/manage/parts";
import { RemindAllButton, RentToConfirmCard } from "@/components/manage/rent-extras";
import { RoomLink, Screen, Table, Toolbar, buildingOptions, dateIN, monthShort, ordinal, rupees, td, useWide } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { type Tenancy, WHOLE_UNIT, daysOverdue, dueFor, electricityNotCollected, isActive, isPaid, monthKey, monthLabel, nextMonth, payState, previousMonth, rentDueDate, tenancyMonths, unitName, unpaidMonths } from "@/lib/manage/models";
import { type Dashboard, findUnit, monthRent } from "@/lib/manage/views";

export default function Rent() {
  return (
    <Screen title="Rent" description="Who has paid and who hasn’t, month by month.">
      {(d) => <Month d={d} />}
    </Screen>
  );
}

/* Shared by the two tables so their columns line up under each other. */
const col = { tenant: "w-[19%]", where: "w-[31%]", amount: "w-[15%]", state: "w-[22%]", action: "w-[13%]" };

const arrow = "flex size-9 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-brand";

function Month({ d }: { d: Dashboard }) {
  const { now, rentToConfirm } = useManage();
  const thisMonth = monthKey(now);
  const [month, setMonth] = useState(thisMonth);
  const [building, setBuilding] = useState("");
  // On a phone or a narrow column the Paid list is folded away while anyone still owes; null leaves that choice to the page.
  const [showPaid, setShowPaid] = useState<boolean | null>(null);
  // Narrows both lists to one tenant or room. The month's totals stay those of everyone.
  const [query, setQuery] = useState("");
  // Tables from 56rem of room, cards below it: only the one in use is rendered.
  const [box, wide] = useWide(56);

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
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const matches = (t: Tenancy) => {
    if (!q) return true;
    const u = findUnit(d, t.unitId);
    return [t.name, u?.building.name, u ? unitName(u.unit) : null].some((x) => x?.toLowerCase().includes(q)) || (digits.length >= 3 && t.phone.replace(/\D/g, "").includes(digits));
  };
  const pending = m.pending.filter(matches);
  // Rent of this month that tenants who have since moved out never paid: not in "Not paid yet" (nobody to remind), but not paid either.
  const leftOwing = d.tenancies.filter((t) => !isActive(t) && (!building || t.buildingId === building) && tenancyMonths(t, now).includes(month) && !isPaid(t, month));
  const paid = m.paid.filter(matches);
  // Paid before the month's electricity bill was added: the share is still to be collected.
  const powerOwed = m.paid.filter((t) => electricityNotCollected(t, month) > 0);
  const count = (shown: number, all: number) => (q ? `${shown} of ${all}` : String(all));
  // Someone looked for is shown wherever they are, so the folded Paid list opens for a search.
  const paidOpen = showPaid ?? (m.pending.length === 0 || q !== "");
  // Tenants who say they have paid this month by UPI and are waiting for an answer (the card above the totals).
  const reported = new Set(rentToConfirm.filter((r) => r.month === month).map((r) => r.tenancyId));

  const where = (t: Tenancy) => {
    const u = findUnit(d, t.unitId);
    return u ? <><RoomLink u={u} />{t.bed !== WHOLE_UNIT && <span className="block text-xs text-muted-2">Bed {t.bed}</span>}</> : <span className="text-muted-2">Room removed</span>;
  };
  /** The same on one line, for a phone. */
  const whereLine = (t: Tenancy) => {
    const u = findUnit(d, t.unitId);
    return u ? <><RoomLink u={u} />{t.bed !== WHOLE_UNIT && <span className="text-xs text-muted-2"> · Bed {t.bed}</span>}</> : <span className="text-muted-2">Room removed</span>;
  };
  const amount = (t: Tenancy) => (
    <>
      <span className="block font-semibold tabular-nums">{rupees(dueFor(t, month))}</span>
      {(t.electricity[month] ?? 0) > 0 && <span className="block text-xs text-muted-2">incl. {rupees(t.electricity[month])} electricity</span>}
    </>
  );
  /** How late, plus what else the owner should know before chasing: a UPI payment waiting for an answer, older months still owed. */
  const status = (t: Tenancy) => {
    const late = daysOverdue(t, month, now);
    const earlier = unpaidMonths(t, now).filter((x) => x < month);
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        {late > 0 ? <Pill tone="red">{late} {late === 1 ? "day" : "days"} late</Pill> : <Pill tone="amber">Due on the {ordinal(rentDueDate(t, month).getDate())}</Pill>}
        {reported.has(t.id) && <Pill tone="blue">Reported paid by UPI</Pill>}
        {earlier.length > 0 && <Pill tone="red">{earlier.map((x) => monthShort(x).split(" ")[0]).join(", ")} also unpaid</Pill>}
      </span>
    );
  };
  const paidHow = (t: Tenancy) => {
    const s = payState(t, month);
    return <Pill tone={s === "late" ? "amber" : "green"}>{s === "late" ? "Paid late" : s === "onTime" ? "Paid on time" : "Paid"}</Pill>;
  };

  return (
    <>
      <Toolbar>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="admin-card flex flex-1 items-center gap-1 rounded-full p-1 sm:flex-none">
            <button type="button" className={arrow} disabled={month <= first} onClick={() => setMonth(previousMonth(month))}>
              <ChevronLeft className="size-4" aria-hidden />
              <span className="sr-only">Previous month</span>
            </button>
            <span className="min-w-36 flex-1 text-center text-sm font-bold" aria-live="polite">{monthLabel(month)}</span>
            <button type="button" className={arrow} disabled={month >= thisMonth} onClick={() => setMonth(nextMonth(month))}>
              <ChevronRight className="size-4" aria-hidden />
              <span className="sr-only">Next month</span>
            </button>
          </div>
          {month !== thisMonth && <Button size="sm" variant="ghost" onClick={() => setMonth(thisMonth)}>This month</Button>}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <span className="relative block w-full sm:w-56">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-2" aria-hidden />
            <input
              type="text"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              aria-label="Find a tenant or room"
              placeholder="Find a tenant or room"
              className={`${field} pr-9 pl-9`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-2 hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
                <X className="size-4" aria-hidden />
                <span className="sr-only">Clear the search</span>
              </button>
            )}
          </span>
          {d.buildings.length > 1 && (
            <Select aria-label="Property" className="sm:w-52" value={building} onChange={setBuilding} options={[["", "All properties"], ...buildingOptions(d)]} />
          )}
        </div>
      </Toolbar>

      <RentToConfirmCard d={d} />

      {/* How much room these cards have depends on the sidebar as well as the screen, so they go by their own width: three figures from 32rem, cards two across from 36rem, tables from 56rem. */}
      <div ref={box} className="@container">
      <section className="admin-card mb-4 rounded-2xl p-4 sm:p-5">
        <dl className="grid grid-cols-2 gap-4 @lg:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-2">Collected</dt>
            <dd className="text-2xl leading-tight font-bold tracking-tight tabular-nums text-ok @lg:text-[1.75rem]">{rupees(m.collected)}</dd>
            <dd className="text-xs text-muted-2">from {m.paid.length} {m.paid.length === 1 ? "tenant" : "tenants"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-2">Still to collect</dt>
            <dd className={`text-2xl leading-tight font-bold tracking-tight tabular-nums @lg:text-[1.75rem] ${m.pendingAmount > 0 ? "text-brand" : "text-ink"}`}>{rupees(m.pendingAmount)}</dd>
            <dd className="text-xs text-muted-2">
              {m.pending.length === 0 ? "nobody owes this month" : `${m.pending.length} ${m.pending.length === 1 ? "tenant" : "tenants"} in ${m.roomsWithDues} ${m.roomsWithDues === 1 ? "room" : "rooms"}`}
            </dd>
          </div>
          {/* A narrow card has room for two figures; there the expected total rides on the bar below. */}
          <div className="hidden @lg:block">
            <dt className="text-xs text-muted-2">Expected for {monthLabel(month).split(" ")[0]}</dt>
            <dd className="text-[1.75rem] leading-tight font-bold tracking-tight tabular-nums">{rupees(m.expected)}</dd>
            <dd className="text-xs text-muted-2">rent plus electricity shares</dd>
          </div>
        </dl>
        <div className="mt-4 flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink/[0.08]" role="img" aria-label={`${share}% of the month’s rent collected`}>
            <div className="h-full rounded-full bg-ok motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${Math.min(100, share)}%` }} />
          </div>
          <span className="text-xs whitespace-nowrap tabular-nums">
            <span className="font-semibold">{share}%</span>
            <span className="text-muted-2 @lg:hidden"> of {rupees(m.expected)}</span>
          </span>
        </div>
      </section>

      <section className="admin-card mb-4 overflow-hidden rounded-2xl">
        <CardHead
          title="Not paid yet"
          icon={Clock}
          right={
            <span className="flex items-center gap-3">
              {/* Reminds everyone who owes, so it steps aside while the list shows only some of them. */}
              {/* Also on an earlier month: the reminder is about any unpaid month, and that is where an owner looks for old dues. */}
              {!building && !q && <RemindAllButton pending={m.pending.length} />}
              <span className="text-xs text-muted-2">{count(pending.length, m.pending.length)}</span>
            </span>
          }
        />
        {m.pending.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-5 py-8 text-center">
            <p className="flex items-center justify-center gap-2 text-sm font-semibold text-ok">
              <CircleCheck className="size-4" aria-hidden /> {m.expected === 0 ? "No rent was tracked this month." : leftOwing.length > 0 ? "Everyone living here has paid this month." : "Everyone has paid this month."}
            </p>
            {leftOwing.length > 0 && (
              <p className="text-sm text-muted-2">
                {rupees(leftOwing.reduce((sum, t) => sum + dueFor(t, month), 0))} from {leftOwing.length === 1 ? `${leftOwing[0].name || "a tenant"}, who has moved out, was` : `${leftOwing.length} tenants who have moved out was`} never marked paid.{" "}
                <Link href="/manage/tenants/moved-out" className="font-semibold">See moved out</Link>
              </p>
            )}
          </div>
        ) : pending.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">Nobody who still owes matches “{query.trim()}”.</p>
        ) : wide ? (
              <Table head={["Tenant", "Where", "Amount", "Due", "Actions"]} min="42rem">
                {pending.map((t) => (
                  <tr key={t.id}>
                    <td className={`${td("first")} ${col.tenant}`}><TenantCell t={t} /></td>
                    <td className={`${td()} ${col.where}`}>{where(t)}</td>
                    <td className={`${td()} ${col.amount} whitespace-nowrap`}>{amount(t)}</td>
                    <td className={`${td()} ${col.state}`}>{status(t)}</td>
                    <td className={`${td("last")} ${col.action} text-right`}><PaidButton t={t} month={month} size="xs" /></td>
                  </tr>
                ))}
              </Table>
        ) : (
            <ul className="-mb-px grid @[36rem]:grid-cols-2">
              {pending.map((t) => (
                <li key={t.id} className="flex flex-col gap-1.5 border-b border-ink/[0.07] px-4 py-3 text-sm @[36rem]:odd:border-r">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><TenantCell t={t} /></div>
                    <span className="text-right whitespace-nowrap">{amount(t)}</span>
                  </div>
                  <div className="truncate">{whereLine(t)}</div>
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-0.5">{status(t)}<span className="ml-auto"><PaidButton t={t} month={month} /></span></div>
                </li>
              ))}
            </ul>
        )}
      </section>

      {powerOwed.length > 0 && (
        <section className="admin-card mb-4 overflow-hidden rounded-2xl border-star/30">
          <CardHead
            title="Electricity added after the rent was paid"
            icon={Clock}
            tint="#b45309"
            right={<span className="text-xs text-muted-2">{rupees(powerOwed.reduce((sum, t) => sum + electricityNotCollected(t, month), 0))}</span>}
          />
          <p className="px-5 pt-3 text-sm text-muted-2">These tenants had already paid {monthLabel(month)} when the meter reading was saved, so their share isn’t in what they paid. Collect it, then mark it here.</p>
          <ul className="divide-y divide-ink/[0.07] text-sm">
            {powerOwed.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span className="min-w-0">
                  <Link href={`/manage/tenants/${t.id}`} className="font-bold text-ink hover:text-brand-dark">{t.name || "No name"}</Link>
                  <span className="block truncate text-xs text-muted-2">{whereLine(t)}</span>
                </span>
                <ElectricityOwed t={t} month={month} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.paid.length > 0 && (
        <section className="admin-card overflow-hidden rounded-2xl">
          <CardHead
            title="Paid"
            icon={CircleCheck}
            tint="#16803c"
            right={
              <span className="flex items-center gap-2">
                <span className="text-xs text-muted-2">{count(paid.length, m.paid.length)}</span>
                {!wide && (
                  <button
                    type="button"
                    aria-expanded={paidOpen}
                    aria-controls="rent-paid-list"
                    onClick={() => setShowPaid(!paidOpen)}
                    className="flex h-9 items-center gap-1 rounded-full pr-1.5 pl-3 text-sm font-bold text-ink hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-brand"
                  >
                    {paidOpen ? "Hide" : "Show"}
                    <ChevronDown className={`size-4 motion-safe:transition-transform ${paidOpen ? "rotate-180" : ""}`} aria-hidden />
                  </button>
                )}
              </span>
            }
          />
          {wide && paid.length === 0 && <p className="px-5 py-8 text-center text-sm text-muted-2">Nobody who has paid matches “{query.trim()}”.</p>}
          {wide && paid.length > 0 && (
            <Table head={["Tenant", "Where", "Amount", "Paid", "Actions"]} min="42rem">
              {paid.map((t) => (
                <tr key={t.id}>
                  <td className={`${td("first")} ${col.tenant}`}><TenantCell t={t} /></td>
                  <td className={`${td()} ${col.where}`}>{where(t)}</td>
                  <td className={`${td()} ${col.amount} font-semibold whitespace-nowrap tabular-nums`}>{rupees(t.payments[month])}</td>
                  <td className={`${td()} ${col.state}`}>
                    {paidHow(t)}
                    {t.paidOn[month] !== undefined && <span className="mt-1 block text-xs text-muted-2">marked on {dateIN(t.paidOn[month])}</span>}
                  </td>
                  <td className={`${td("last")} ${col.action} text-right`}>{isActive(t) && <PaidButton t={t} month={month} paid size="xs" />}</td>
                </tr>
              ))}
            </Table>
          )}
          {!wide && (
          <div id="rent-paid-list">
            {paid.length === 0 ? (
              <p className="px-4 py-3 text-sm text-muted-2">Nobody who has paid matches “{query.trim()}”.</p>
            ) : paidOpen ? (
              <ul className="-mb-px grid @[36rem]:grid-cols-2">
                {paid.map((t) => (
                  <li key={t.id} className="flex flex-col gap-1 border-b border-ink/[0.07] px-4 py-3 text-sm @[36rem]:odd:border-r">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={`/manage/tenants/${t.id}`} className="min-w-0 truncate font-bold text-ink hover:text-brand-dark">{t.name || "No name"}</Link>
                      <span className="font-semibold whitespace-nowrap tabular-nums">{rupees(t.payments[month])}</span>
                    </div>
                    <div className="truncate">{whereLine(t)}</div>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2">{paidHow(t)}{isActive(t) && <PaidButton t={t} month={month} paid />}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-sm text-muted-2">{rupees(m.collected)} from {m.paid.length} {m.paid.length === 1 ? "tenant" : "tenants"}.</p>
            )}
          </div>
          )}
        </section>
      )}
      </div>
    </>
  );
}
