"use client";

import { LockKeyhole, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { DAY_MS } from "@/lib/manage/models";
import { usePlanCatalog } from "@/lib/client/plan-catalog";
import { cheapestFor, discountPercent } from "@/lib/domain/plan-catalog";
import { type Entitlement, PLAN_NAME, type PaidTier, TRIAL_BANNER_DAYS, premiumEnded } from "@/lib/manage/plans";
import type { Dashboard } from "@/lib/manage/views";
import { useManage } from "./manage-context";
import { Screen, dateIN, rupees } from "./ui";

/**
 * The owner's plan as it stands right now. The context looks again the moment the free premium or a
 * plan runs out, so a page left open locks on time instead of at the next reload.
 */
export function usePlanNow(): { plan: Entitlement; premiumLocked: boolean } {
  const { plan, premiumLocked } = useManage();
  return { plan, premiumLocked };
}

/** "Your free premium ended on 1 Jul 2027", or the paid plan that ran out after it. Null while the trial or a plan runs. */
export function endedTitle(plan: Entitlement): string | null {
  const ended = premiumEnded(plan);
  return ended && `Your ${ended.what === "trial" ? "free premium" : `${PLAN_NAME[ended.what]} plan`} ended on ${dateIN(ended.at)}`;
}

/** What a plan brings back, in a few words. */
const UNLOCKS: Record<PaidTier, string> = {
  PREMIUM: "Premium unlocks expenses and profit, reports, analytics, the electricity split, staff, inventory, rent agreements and tenant documents.",
  MULTI: "Pro is everything in Premium, plus caretakers who manage a property for you.",
};

/**
 * "₹499 a month ₹1,999 · 75% off": the price saved in the admin console, and, when there is an offer,
 * the real price it is cut from with the cut worked out from the two. A short placeholder while it loads.
 */
export function PlanPrice({ tier = "PREMIUM" }: { tier?: PaidTier }) {
  const { catalog } = usePlanCatalog();
  // The cheapest plan owners can ask for that brings this access back.
  const o = catalog && cheapestFor(catalog, tier);
  if (!o) return <span className="inline-block h-[1em] w-28 animate-pulse rounded bg-ink/[0.07] align-middle" aria-label="Loading the price" />;
  const off = discountPercent(o);
  return (
    <span>
      <span className="font-bold text-ink tabular-nums">{rupees(o.price)}</span> a month
      {off !== null && o.was !== null && (
        <>
          {" "}
          <span className="whitespace-nowrap">
            <span className="sr-only">instead of </span>
            <s className="tabular-nums">{rupees(o.was)}</s> · {off}% off
          </span>
        </>
      )}
    </span>
  );
}

/**
 * Why a premium page can't add or change anything right now, and where to switch it back on. Once
 * the free premium (or a paid plan) has run out it says so, with the date: that the records are
 * kept, what a plan unlocks and what it costs.
 */
/** `cared`: they also look after someone else's place, which their owner's plan covers, so the page stays open for it. */
export function PlanLocked({ feature, team = false, records = true, cared = false }: { feature: string; team?: boolean; records?: boolean; cared?: boolean }) {
  const { plan } = usePlanNow();
  const ended = endedTitle(plan);
  const tier = team ? "MULTI" : "PREMIUM";
  return (
    <section className="admin-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-coral/30 bg-blush px-5 py-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-brand" aria-hidden>
        <LockKeyhole className="size-4" />
      </span>
      <div className="min-w-0 flex-1 basis-64 text-sm">
        <p className="font-bold text-brand-dark">{ended ?? `${feature} ${team ? "come with the Pro plan" : "is a premium feature"}`}</p>
        <p className="text-muted-2">
          {team
            ? ended
              ? "Your caretakers are paused, not removed. They get their access back as soon as Pro is active."
              : "Your caretakers get their access back as soon as Pro is active."
            : ended
              ? records
                ? `${feature}: everything you recorded is kept and nothing is deleted. You can still delete records; adding and changing needs a plan.`
                : `${feature} opens again as soon as a plan is active. Your records are kept and nothing is deleted.`
              : records
                ? "What you recorded is kept, and you can still delete it. Adding and changing needs an active plan."
                : "It opens again as soon as a plan is active. Nothing you recorded is deleted."}
        </p>
        {cared && <p className="text-muted-2">This is for your own properties. The places you look after still work here: their owner’s plan covers them.</p>}
        {ended && <p className="text-muted-2">{UNLOCKS[tier]}</p>}
        <p className="mt-1 text-muted-2"><PlanPrice tier={tier} /></p>
      </div>
      <ButtonLink href="/manage/plans" size="sm">See plans</ButtonLink>
    </section>
  );
}

/**
 * A premium page: like Screen, and tells the page whether the tools are locked. Pages that keep
 * records (expenses, staff…) stay readable when locked; `worksOnlyWithPlan` pages (reports, the
 * agreement) are worked out from the owner's records and show only the lock, as in the app.
 * `teaser` replaces both while locked: the free part of the page, with its own lock card.
 */
export function PremiumScreen({ title, description, worksOnlyWithPlan = false, teaser, children }: { title: string; description?: string; worksOnlyWithPlan?: boolean; teaser?: (d: Dashboard) => React.ReactNode; children: (d: Dashboard, locked: boolean) => React.ReactNode }) {
  const { premiumLocked: locked, scope } = useManage();
  // Someone who also looks after another owner's place keeps the page for it: that owner's plan
  // decides there (the rules check it). Writes to their own properties are still refused with
  // planRequired by the repo, so the controls stay on and the card says why.
  const cared = locked && !worksOnlyWithPlan && !teaser && scope.cared.length > 0;
  return (
    <Screen title={title} description={description}>
      {(d) =>
        locked && teaser ? (
          teaser(d)
        ) : (
          <>
            {locked && <PlanLocked feature={title} records={!worksOnlyWithPlan} cared={cared} />}
            {locked && worksOnlyWithPlan ? null : children(d, locked && !cared)}
          </>
        )
      }
    </Screen>
  );
}

/** In the last 30 days of the free premium: when it ends, and what to do. For 30 days after: that it ended. */
export function TrialBanner() {
  const { isOwner } = useManage();
  const { plan } = usePlanNow();
  if (!isOwner) return null;
  const ended = premiumEnded(plan);
  const justEnded = ended !== null && plan.now - ended.at < TRIAL_BANNER_DAYS * DAY_MS;
  if (!plan.trialEnding && !justEnded) return null;
  return (
    <section className="admin-card mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-star/30 bg-warn-bg px-5 py-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-warn" aria-hidden>
        <Sparkles className="size-4" />
      </span>
      <p className="min-w-0 flex-1 basis-64 text-sm">
        <span className="block font-bold text-ink">{justEnded ? endedTitle(plan) : `Your free premium ends on ${dateIN(plan.trialEnd)}`}</span>
        <span className="block text-muted-2">
          {justEnded ? "The premium tools are locked. Free tools keep working, your records are kept and nothing is deleted." : "Premium tools lock then. Free tools keep working and nothing is deleted."}
        </span>
        {justEnded && <span className="mt-1 block text-muted-2">Premium is <PlanPrice /></span>}
      </p>
      <ButtonLink href="/manage/plans" size="sm" variant="neutral">See plans</ButtonLink>
    </section>
  );
}
