"use client";

import { LockKeyhole, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { DAY_MS } from "@/lib/manage/models";
import { type Entitlement, PLAN_NAME, PLAN_OFFERS, type PlanOffer, TRIAL_BANNER_DAYS, discountPercent, entitlementAt, nextPlanChange, premiumEnded } from "@/lib/manage/plans";
import type { Dashboard } from "@/lib/manage/views";
import { useManage } from "./manage-context";
import { Screen, dateIN, rupees } from "./ui";

/** The longest a browser timer can wait (about 24 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * The owner's plan as it stands right now. The context works it out when the owner's account
 * changes, but the free premium and a paid plan end by the clock: this looks again at that moment
 * (and when a sleeping tab wakes up), so a page left open locks on time instead of at the next reload.
 */
export function usePlanNow(): { plan: Entitlement; premiumLocked: boolean } {
  const { plan: loaded, isOwner } = useManage();
  // From the moment the page opened: the account may have loaded hours before.
  const [now, setNow] = useState(() => Date.now());
  const plan = entitlementAt(loaded, now);
  const next = nextPlanChange(plan);

  useEffect(() => {
    if (next === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      if (Date.now() >= next) setNow(Date.now());
    };
    const wait = () => {
      timer = setTimeout(() => (Date.now() >= next ? look() : wait()), Math.min(Math.max(0, next - Date.now()) + 250, MAX_TIMER_MS));
    };
    wait();
    // A laptop that slept, or a tab in the background, runs its timers late.
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [next]);

  return { plan, premiumLocked: isOwner && !plan.premiumOn };
}

/** "Your free premium ended on 1 Jul 2027", or the paid plan that ran out after it. Null while the trial or a plan runs. */
export function endedTitle(plan: Entitlement): string | null {
  const ended = premiumEnded(plan);
  return ended && `Your ${ended.what === "trial" ? "free premium" : `${PLAN_NAME[ended.what]} plan`} ended on ${dateIN(ended.at)}`;
}

/** What a plan brings back, in a few words. */
const UNLOCKS: Record<PlanOffer["tier"], string> = {
  PREMIUM: "Premium unlocks expenses and profit, reports, analytics, the electricity split, staff, inventory, rent agreements and tenant documents.",
  MULTI: "Multi-user is everything in Premium, plus caretakers who manage a property for you.",
};

/** "₹499 a month ₹1,999 · 75% off": the price, the real price it is cut from, and the cut worked out from the two. */
export function PlanPrice({ tier = "PREMIUM" }: { tier?: PlanOffer["tier"] }) {
  const o = PLAN_OFFERS.find((x) => x.tier === tier)!;
  return (
    <span>
      <span className="font-bold text-ink tabular-nums">{rupees(o.price)}</span> a month{" "}
      <span className="whitespace-nowrap">
        <span className="sr-only">instead of </span>
        <s className="tabular-nums">{rupees(o.was)}</s> · {discountPercent(o)}% off
      </span>
    </span>
  );
}

/**
 * Why a premium page can't add or change anything right now, and where to switch it back on. Once
 * the free premium (or a paid plan) has run out it says so, with the date: that the records are
 * kept, what a plan unlocks and what it costs.
 */
export function PlanLocked({ feature, team = false, records = true }: { feature: string; team?: boolean; records?: boolean }) {
  const { plan } = usePlanNow();
  const ended = endedTitle(plan);
  const tier = team ? "MULTI" : "PREMIUM";
  return (
    <section className="admin-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-coral/30 bg-blush px-5 py-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-brand" aria-hidden>
        <LockKeyhole className="size-4" />
      </span>
      <div className="min-w-0 flex-1 basis-64 text-sm">
        <p className="font-bold text-brand-dark">{ended ?? `${feature} ${team ? "come with the Multi-user plan" : "is a premium feature"}`}</p>
        <p className="text-muted-2">
          {team
            ? ended
              ? "Your caretakers are paused, not removed. They get their access back as soon as Multi-user is active."
              : "Your caretakers get their access back as soon as Multi-user is active."
            : ended
              ? records
                ? `${feature}: everything you recorded is kept and nothing is deleted. You can still delete records; adding and changing needs a plan.`
                : `${feature} opens again as soon as a plan is active. Your records are kept and nothing is deleted.`
              : records
                ? "What you recorded is kept, and you can still delete it. Adding and changing needs an active plan."
                : "It opens again as soon as a plan is active. Nothing you recorded is deleted."}
        </p>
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
  const { premiumLocked: locked } = usePlanNow();
  return (
    <Screen title={title} description={description}>
      {(d) =>
        locked && teaser ? (
          teaser(d)
        ) : (
          <>
            {locked && <PlanLocked feature={title} records={!worksOnlyWithPlan} />}
            {locked && worksOnlyWithPlan ? null : children(d, locked)}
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
