"use client";

import { ArrowLeft, CalendarRange, FileSignature, UserRound } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { CardHead, EmptyState, Pill } from "@/components/admin/ui";
import { useManage } from "@/components/manage/manage-context";
import { ElectricityOwed, PaidButton, StayPills } from "@/components/manage/parts";
import { RentHistoryButton } from "@/components/manage/rent-history";
import { TenantDocsCard } from "@/components/manage/tenant-docs";
import { NoticeDialog, TenantDialog, VacateDialog } from "@/components/manage/tenant-dialogs";
import { AppLinkCard, DepositCard, RemindersCard, StayPhotosCard } from "@/components/manage/tenant-extras";
import { END_REASON_LABEL, RentPill, RoomLink, Screen, Toolbar, dateIN, monthShort, ordinal, phoneHref, rupees } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import { type Tenancy, dueFor, isActive, isPaid, paidByOther, payState, rentDueDay, spaceTitle, tenancyMonths } from "@/lib/manage/models";
import { type UnitView, findUnit } from "@/lib/manage/views";

export default function Tenant() {
  const { id } = useParams<{ id: string }>();
  const { data } = useManage();
  const t = data?.tenancies.find((x) => x.id === id) ?? null;
  const u = t && data ? findUnit(data, t.unitId) : null;
  return (
    <Screen title={t?.name || "Tenant"} description={t && u ? `${u.building.name}, ${spaceTitle(u.unit, t.bed)}` : undefined}>
      {() => (t ? <Detail t={t} u={u} /> : <EmptyState title="Tenant not found">The record may have been removed on another device.</EmptyState>)}
    </Screen>
  );
}

function Detail({ t, u }: { t: Tenancy; u: UnitView | null }) {
  const { now, premiumLocked } = useManage();
  const [open, setOpen] = useState<"edit" | "vacate" | "notice" | null>(null);
  const staying = isActive(t);
  const months = tenancyMonths(t, now);
  const received = Object.values(t.payments).reduce((a, b) => a + b, 0);

  return (
    <>
      <Toolbar>
        <Link href={staying ? "/manage/tenants" : "/manage/tenants/moved-out"} className="flex items-center gap-1.5 text-sm font-bold">
          <ArrowLeft className="size-4" aria-hidden /> {staying ? "Current tenants" : "Moved out"}
        </Link>
        {staying && u && (
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="neutral" onClick={() => setOpen("edit")}>Edit tenant</Button>
            <Button size="sm" variant="neutral" onClick={() => setOpen("notice")}>{t.notice ? "Change move-out date" : "Move-out notice"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen("vacate")}>Record move-out</Button>
          </span>
        )}
      </Toolbar>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="flex flex-col gap-4 max-xl:contents xl:col-span-2">
          <section className="admin-card @container rounded-2xl max-xl:order-1">
            <CardHead title="The stay" icon={UserRound} right={staying ? <RentPill t={t} now={now} /> : <Pill>Moved out</Pill>} />
            <div className="space-y-3 p-4 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                {t.phone ? <a href={phoneHref(t.phone)} className="font-semibold">{formatPhone(t.phone)}</a> : <span className="text-muted-2">No phone</span>}
                {staying && <StayPills t={t} now={now} />}
              </p>
              <dl className="grid grid-cols-2 gap-3 @[36rem]:grid-cols-4">
                {[
                  ["Where", u ? <RoomLink key="w" u={u} /> : "Room removed"],
                  ["Rent", `${rupees(t.rent)} a month`],
                  ["Due on", `the ${ordinal(rentDueDay(t))}`],
                  [staying ? "Since" : "Stayed", staying ? dateIN(t.joinedAt) : `${dateIN(t.joinedAt)} to ${t.leftAt ? dateIN(t.leftAt) : "unknown"}`],
                ].map(([k, v]) => (
                  <div key={String(k)} className="admin-well min-w-0 rounded-xl px-3 py-2">
                    <dt className="text-xs text-muted-2">{k}</dt>
                    <dd className="font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
              {!staying && <p className="text-muted-2">{t.endReason ? `Why they left: ${END_REASON_LABEL[t.endReason].toLowerCase()}.` : "Why they left wasn’t recorded."} Rent received in all: <strong className="text-ink tabular-nums">{rupees(received)}</strong>.</p>}
            </div>
          </section>

          <section className="admin-card rounded-2xl max-xl:order-2">
            <CardHead title="Rent, month by month" icon={CalendarRange} right={<span className="text-xs text-muted-2">{rupees(received)} received</span>} />
            <ul className="divide-y divide-ink/[0.07] text-sm">
              {months.map((m) => {
                const paid = isPaid(t, m);
                const state = payState(t, m);
                const power = t.electricity[m] ?? 0;
                return (
                  <li key={m} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                    <span className="min-w-0">
                      <span className="block">
                        <span className="font-semibold">{monthShort(m)}</span>
                        <span className="ml-2 tabular-nums text-muted-2">{rupees(paid ? t.payments[m] : dueFor(t, m))}</span>
                        {power > 0 && <span className="ml-2 text-xs text-muted-2">incl. {rupees(power)} electricity</span>}
                        {paid && t.paidOn[m] !== undefined && <span className="ml-2 text-xs text-muted-2">on {dateIN(t.paidOn[m])}</span>}
                        {paid && paidByOther(t, m) && <span className="ml-2 text-xs text-muted-2">marked by {u?.building.caretakers[paidByOther(t, m)!] ? `${u.building.caretakers[paidByOther(t, m)!]} (caretaker)` : "a caretaker"}</span>}
                      </span>
                      <RentHistoryButton tenancy={t} month={m} caretakers={u?.building.caretakers ?? {}} />
                      <ElectricityOwed t={t} month={m} size="xs" />
                    </span>
                    <span className="ml-auto flex items-center gap-2">
                      {staying || paid ? <Pill tone={state === "pending" ? "red" : state === "late" ? "amber" : "green"}>{state === "pending" ? "Unpaid" : state === "late" ? "Paid late" : state === "onTime" ? "Paid on time" : "Paid"}</Pill> : <Pill>Not paid</Pill>}
                      {/* A month never paid can still be marked paid after they have left (money that came in late); a paid one is undone only while they stay. */}
                      {(staying || !paid) && <PaidButton t={t} month={m} paid={paid} size="xs" />}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="empty:hidden max-xl:order-6"><StayPhotosCard t={t} /></div>
          {u && <div className="empty:hidden max-xl:order-7"><TenantDocsCard t={t} building={u.building} /></div>}
        </div>

        <div className="flex flex-col gap-4 max-xl:contents">
          {staying && <div className="empty:hidden max-xl:order-3"><AppLinkCard t={t} /></div>}
          {staying && <div className="empty:hidden max-xl:order-4"><RemindersCard t={t} /></div>}
          <div className="empty:hidden max-xl:order-5"><DepositCard t={t} /></div>
          {staying && (
            <section className="admin-card rounded-2xl max-xl:order-8">
              <CardHead title="Rent agreement" icon={FileSignature} right={premiumLocked ? <Pill>Premium</Pill> : undefined} />
              <div className="space-y-3 p-4 text-sm">
                <p className="text-muted-2">Fill in the terms and print an agreement for you and {t.name} to sign.</p>
                <ButtonLink href={`/manage/agreement/${t.id}`} size="sm" variant="neutral">Make the agreement</ButtonLink>
              </div>
            </section>
          )}
        </div>
      </div>

      {u && open === "edit" && <TenantDialog view={u} bedKey={t.bed} tenancy={t} onClose={() => setOpen(null)} />}
      {u && open === "vacate" && <VacateDialog view={u} tenancy={t} onClose={() => setOpen(null)} />}
      {u && open === "notice" && <NoticeDialog view={u} tenancy={t} onClose={() => setOpen(null)} />}
    </>
  );
}
