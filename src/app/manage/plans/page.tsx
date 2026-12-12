"use client";

import { BadgeCheck, Check, PhoneCall } from "lucide-react";
import { CardHead, Pill } from "@/components/admin/ui";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { PlanPrice, endedTitle, usePlanNow } from "@/components/manage/plan-gate";
import { Screen, dateIN, rupees } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { PLAN_NAME as NAME, PLAN_OFFERS, type PlanOffer, discountPercent } from "@/lib/manage/plans";

const FREE = ["Listings on EasyStay", "Tenants and move-outs", "Rent dashboard, UPI Pay rent and reminders", "Complaints and the notice board", "Food menu, waitlist and tenant history"];
const INCLUDES: Record<PlanOffer["tier"], string[]> = {
  PREMIUM: ["Everything in Free", "Expenses, profit and export reports", "Analytics and listing insights", "Electricity bill split", "Staff and inventory", "Rent agreement and tenant documents", "Featured listing"],
  MULTI: ["Everything in Premium", "Caretakers: invite people to manage a property for you", "See what each caretaker changed"],
};

export default function Plans() {
  const { isOwner } = useManage();
  return (
    <Screen title="Plans" description="What your account has now, and how to keep the premium tools.">
      {() => (isOwner ? <Body /> : <OwnerOnly title="Plans are the owner’s">The owner of each place you look after chooses its plan. Your access follows theirs.</OwnerOnly>)}
    </Screen>
  );
}

function Body() {
  const { planRequest, repo } = useManage();
  // As it stands this minute: a page left open says "ended" when the free premium or the plan runs out.
  const { plan } = usePlanNow();
  const { busy, run } = useManageAction();
  const active = plan.activePlan;
  const ended = endedTitle(plan);

  return (
    <>
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Your plan" icon={BadgeCheck} right={<Pill tone={plan.premiumOn ? "green" : "gray"}>{active ? NAME[active.tier as PlanOffer["tier"]] : plan.inTrial ? "Free premium" : "Free"}</Pill>} />
        <div className="space-y-2 p-5 text-sm">
          {active ? (
            <p>
              <strong>{NAME[active.tier as PlanOffer["tier"]]}</strong> is active until <strong>{dateIN(active.activeUntil)}</strong>.
              {active.tier === "PREMIUM" && " Caretakers need Multi-user."}
            </p>
          ) : plan.inTrial ? (
            <p>
              Every premium tool and caretakers are free until <strong>{dateIN(plan.trialEnd)}</strong> ({plan.trialDaysLeft} {plan.trialDaysLeft === 1 ? "day" : "days"} left).
            </p>
          ) : (
            <>
              <p className="text-base font-bold text-brand-dark">{ended}</p>
              <p>You are on the Free plan now. The premium tools are locked; everything you recorded with them is kept and nothing is deleted.</p>
              <p className="text-muted-2">Premium brings them back for <PlanPrice />. Ask for it below and EasyStay calls you.</p>
            </>
          )}
          {plan.inTrial && active && <p className="text-muted-2">Your free premium also runs until {dateIN(plan.trialEnd)}.</p>}
        </div>
      </section>

      {planRequest && (
        <section className="admin-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-info/20 bg-info-bg px-5 py-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-info" aria-hidden>
            <PhoneCall className="size-4" />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="block font-bold">You asked for {NAME[planRequest.tier as PlanOffer["tier"]]}{planRequest.createdAt ? ` on ${dateIN(planRequest.createdAt)}` : ""}</span>
            <span className="block text-muted-2">EasyStay will call you to take the payment, then switch the plan on. You’ll see it here.</span>
          </p>
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void run(() => repo.withdrawPlanRequest(), "Request withdrawn.")}>Withdraw request</Button>
        </section>
      )}

      {/* Three cards of one height, their buttons on one line. */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="admin-card flex flex-col rounded-2xl p-5">
          <h2 className="flex items-center justify-between gap-2 text-base font-bold">
            Free
            {!plan.premiumOn && <Pill tone="green">Your plan now</Pill>}
          </h2>
          <p className="mt-2 text-[1.75rem] leading-none font-bold tracking-tight tabular-nums">₹0</p>
          <p className="mt-1 text-xs text-muted-2">Always</p>
          <Includes items={FREE} />
          <p className="mt-auto pt-5 text-center text-xs text-muted-2">Included with every account</p>
        </section>
        {PLAN_OFFERS.map((o) => {
          const mine = active?.tier === o.tier;
          const asked = planRequest?.tier === o.tier;
          return (
            <section key={o.tier} className={`admin-card flex flex-col rounded-2xl p-5 ${o.tier === "PREMIUM" ? "border-coral/50 ring-4 ring-coral/10" : ""}`}>
              <h2 className="flex items-center justify-between gap-2 text-base font-bold">
                {NAME[o.tier]}
                {mine && <Pill tone="green">Active</Pill>}
              </h2>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
                <span className="text-[1.75rem] leading-none font-bold tracking-tight tabular-nums">{rupees(o.price)}</span>
                <span className="text-sm text-muted-2">a month</span>
              </p>
              <p className="mt-1 text-xs text-muted-2">
                <s className="tabular-nums">{rupees(o.was)}</s> · <span className="font-semibold text-ok">{discountPercent(o)}% off</span>
              </p>
              <Includes items={INCLUDES[o.tier]} />
              <span className="block pt-5" aria-hidden />
              <Button
                size="sm"
                variant={o.tier === "PREMIUM" ? "primary" : "neutral"}
                className="mt-auto w-full"
                loading={busy}
                disabled={asked}
                onClick={() => void run(() => repo.requestPlan(o.tier), `Asked for ${NAME[o.tier]}. EasyStay will call you.`)}
              >
                {asked ? "Requested" : mine ? `Renew ${NAME[o.tier]}` : `Ask for ${NAME[o.tier]}`}
              </Button>
            </section>
          );
        })}
      </div>
      <section className="admin-card mt-4 flex items-start gap-3 rounded-2xl px-5 py-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blush text-brand" aria-hidden>
          <PhoneCall className="size-4" />
        </span>
        <p className="min-w-0 max-w-[70ch] text-sm">
          <span className="block font-bold">How paying works</span>
          <span className="block text-muted-2">There is no online payment here. When you ask for a plan, EasyStay calls the number on your account, takes the payment and switches the plan on, usually within 15 minutes of the payment.</span>
        </p>
      </section>
    </>
  );
}

const Includes = ({ items }: { items: string[] }) => (
  <ul className="mt-4 space-y-2 text-sm">
    {items.map((x) => (
      <li key={x} className="flex gap-2">
        <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
        <span>{x}</span>
      </li>
    ))}
  </ul>
);
