"use client";

import { BadgeCheck, Check, PhoneCall } from "lucide-react";
import { CardHead, Pill } from "@/components/admin/ui";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { useNamedAction } from "@/components/manage/parts";
import { PlanPrice, endedTitle, usePlanNow } from "@/components/manage/plan-gate";
import { Screen, dateIN, rupees } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { usePlanCatalog } from "@/lib/client/plan-catalog";
import { FREE_PLAN_ID, byPrice, cardLines, discountPercent, groupFeatures, planById, planFeatures, planFor, type CatalogPlan, type PlanCatalog } from "@/lib/domain/plan-catalog";
import { DAY_MS } from "@/lib/manage/models";
import { PLAN_NAME as NAME, RENEW_WINDOW_DAYS, type PaidTier } from "@/lib/manage/plans";

/** Up to four cards side by side from lg up; more wrap. */
const GRID_COLS = ["", "lg:grid-cols-1", "lg:grid-cols-2", "lg:grid-cols-3", "lg:grid-cols-4"] as const;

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
  // Which request is going out (a plan's id, or "withdraw"): only its button spins.
  const { busy, doing, run } = useNamedAction();
  // The plans, prices and features saved in the admin console.
  const { catalog, failed, retry } = usePlanCatalog();
  const active = plan.activePlan;
  const ended = endedTitle(plan);
  // The plan they're on: the one bought, else the plan for their access level.
  const mine = active && catalog ? planFor(catalog, active.tier, active.planId) : null;
  const mineName = mine?.name ?? (active ? NAME[active.tier as PaidTier] : null);
  // The app asks for an access level, not a plan: the team chooses the plan on the call.
  const ask = (p: CatalogPlan) => void run(p.id, () => repo.requestPlan(p.access as PaidTier), `Asked for ${p.name}. EasyStay will call you.`);
  const asked = (p: CatalogPlan) => planRequest?.tier === p.access;
  const renewFrom = active ? active.activeUntil - RENEW_WINDOW_DAYS * DAY_MS : 0;
  const tooEarly = !!active && plan.now < renewFrom;
  // While a plan runs: renew it, or move up to an offered plan with more access.
  const choices = active && catalog ? byPrice(catalog.plans.filter((p) => p.id === mine?.id || (active.tier === "PREMIUM" && p.access === "MULTI" && p.offered))) : [];

  return (
    <>
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Your plan" icon={BadgeCheck} right={<Pill tone={plan.premiumOn ? "green" : "gray"}>{mineName ?? (plan.inTrial ? "Free premium" : (catalog && planById(catalog, FREE_PLAN_ID)?.name) || "Free")}</Pill>} />
        <div className="space-y-2 p-5 text-sm">
          {active ? (
            <p>
              <strong>{mineName}</strong> is active until <strong>{dateIN(active.activeUntil)}</strong>.
              {active.tier === "PREMIUM" && " Caretakers need a plan that includes them."}
            </p>
          ) : plan.inTrial ? (
            <p>
              Every premium tool and caretakers are free until <strong>{dateIN(plan.trialEnd)}</strong> ({plan.trialDaysLeft} {plan.trialDaysLeft === 1 ? "day" : "days"} left).
            </p>
          ) : (
            <>
              <p className="text-base font-bold text-brand-dark">{ended}</p>
              <p>You are on the Free plan now. The premium tools are locked; everything you recorded with them is kept and nothing is deleted.</p>
              <p className="text-muted-2">A plan brings them back from <PlanPrice />. Ask for one below and EasyStay calls you.</p>
            </>
          )}
          {plan.inTrial && active && <p className="text-muted-2">Your free premium also runs until {dateIN(plan.trialEnd)}.</p>}
          {mine && catalog && <ByCategory catalog={catalog} plan={mine} />}
          {active && choices.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-3">
              {choices.map((p) => {
                const renew = p.id === mine?.id;
                return (
                  <Button
                    key={p.id}
                    size="sm"
                    variant={renew ? "neutral" : "primary"}
                    loading={doing === p.id}
                    disabled={busy || asked(p) || (renew && tooEarly)}
                    title={renew && tooEarly ? `Renewing opens on ${dateIN(renewFrom)}` : undefined}
                    onClick={() => ask(p)}
                  >
                    {asked(p) ? `${p.name} requested` : renew ? `Renew ${p.name}` : `Ask for ${p.name} · ${rupees(p.price)} a month`}
                  </Button>
                );
              })}
              {tooEarly && <p className="basis-full text-xs text-muted-2">You can renew from {dateIN(renewFrom)}, {RENEW_WINDOW_DAYS} days before it ends.</p>}
            </div>
          )}
        </div>
      </section>

      {planRequest && (
        <section className="admin-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-info/20 bg-info-bg px-5 py-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-info" aria-hidden>
            <PhoneCall className="size-4" />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="block font-bold">You asked for {(catalog && planFor(catalog, planRequest.tier)?.name) ?? NAME[planRequest.tier as PaidTier]}{planRequest.createdAt ? ` on ${dateIN(planRequest.createdAt)}` : ""}</span>
            <span className="block text-muted-2">EasyStay will call you to take the payment, then switch the plan on. You’ll see it here.</span>
          </p>
          <Button size="sm" variant="ghost" loading={doing === "withdraw"} disabled={busy} onClick={() => void run("withdraw", () => repo.withdrawPlanRequest(), "Request withdrawn.")}>Withdraw request</Button>
        </section>
      )}

      {/* Shown only while no plan is bought; an active plan is renewed from the card above. */}
      {!active &&
        (catalog ? (
          <PlanCards catalog={catalog} premiumOn={plan.premiumOn} busy={busy} doing={doing} asked={asked} onAsk={ask} />
        ) : failed ? (
          <section role="alert" className="admin-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4 text-sm">
            <span className="font-semibold text-brand-dark">Couldn’t load the plans. Check your connection.</span>
            <Button size="sm" variant="neutral" onClick={retry}>Try again</Button>
          </section>
        ) : (
          <div aria-busy className="grid gap-4 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="admin-card h-80 animate-pulse rounded-2xl" />)}
          </div>
        ))}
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

/** The plans owners can ask for, cheapest first: Free, then each offered paid plan. Cards of one height, their buttons on one line. */
function PlanCards({ catalog, premiumOn, busy, doing, asked, onAsk }: { catalog: PlanCatalog; premiumOn: boolean; busy: boolean; doing: string | null; asked: (p: CatalogPlan) => boolean; onAsk: (p: CatalogPlan) => void }) {
  const shown = byPrice(catalog.plans.filter((p) => p.offered || p.id === FREE_PLAN_ID));
  // The cheapest paid plan is the one to look at first.
  const featured = shown.find((p) => p.access !== "FREE")?.id;
  return (
    <div className={`grid gap-4 ${GRID_COLS[Math.min(shown.length, 4)]}`}>
      {shown.map((p) => {
        const off = discountPercent(p);
        const free = p.access === "FREE";
        return (
          <section key={p.id} className={`admin-card flex flex-col rounded-2xl p-5 ${p.id === featured ? "border-coral/50 ring-4 ring-coral/10" : ""}`}>
            <h2 className="flex items-center justify-between gap-2 text-base font-bold">
              {p.name}
              {free && !premiumOn && <Pill tone="green">Your plan now</Pill>}
            </h2>
            <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
              <span className="text-[1.75rem] leading-none font-bold tracking-tight tabular-nums">{rupees(p.price)}</span>
              {!free && <span className="text-sm text-muted-2">a month</span>}
            </p>
            {/* Same height with or without an offer, so the lists line up. */}
            <p className="mt-1 min-h-4 text-xs text-muted-2">
              {free ? "Always" : off !== null && p.was !== null && <><s className="tabular-nums">{rupees(p.was)}</s> · <span className="font-semibold text-ok">{off}% off</span></>}
            </p>
            <Includes items={cardLines(catalog, p)} />
            {free ? (
              <p className="mt-auto pt-5 text-center text-xs text-muted-2">Included with every account</p>
            ) : (
              <>
                <span className="block pt-5" aria-hidden />
                <Button size="sm" variant={p.id === featured ? "primary" : "neutral"} className="mt-auto w-full" loading={doing === p.id} disabled={busy || asked(p)} onClick={() => onAsk(p)}>
                  {asked(p) ? "Requested" : `Ask for ${p.name}`}
                </Button>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Everything the owner's plan includes, under its category headings. */
const ByCategory = ({ catalog, plan }: { catalog: PlanCatalog; plan: CatalogPlan }) => (
  <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
    {groupFeatures(planFeatures(catalog, plan)).map((g) => (
      <div key={g.category}>
        <h3 className="text-xs font-bold tracking-wide text-muted-2 uppercase">{g.name}</h3>
        <Includes items={g.features.map((x) => x.name)} tight />
      </div>
    ))}
  </div>
);

const Includes = ({ items, tight }: { items: string[]; tight?: boolean }) => (
  <ul className={`${tight ? "mt-2" : "mt-4"} space-y-2 text-sm`}>
    {items.map((x, i) => (
      <li key={x} className={`flex gap-2 ${i === 0 && x.startsWith("Everything in") ? "font-semibold" : ""}`}>
        <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
        <span>{x}</span>
      </li>
    ))}
  </ul>
);
