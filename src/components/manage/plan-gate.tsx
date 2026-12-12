"use client";

import { LockKeyhole, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import type { Dashboard } from "@/lib/manage/views";
import { useManage } from "./manage-context";
import { Screen, dateIN } from "./ui";

/** Why a premium page can't add or change anything right now, and where to switch it back on. */
export const PlanLocked = ({ feature, team = false, records = true }: { feature: string; team?: boolean; records?: boolean }) => (
  <section className="admin-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-coral/30 bg-blush px-5 py-4">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-brand" aria-hidden>
      <LockKeyhole className="size-4" />
    </span>
    <p className="min-w-0 flex-1 text-sm">
      <span className="block font-bold text-brand-dark">{feature} {team ? "come with the Multi-user plan" : "is a premium feature"}</span>
      <span className="block text-muted-2">
        {team ? "Your caretakers get their access back as soon as Multi-user is active." : records ? "What you recorded is kept, and you can still delete it. Adding and changing needs an active plan." : "It opens again as soon as a plan is active. Nothing you recorded is deleted."}
      </span>
    </p>
    <ButtonLink href="/manage/plans" size="sm">See plans</ButtonLink>
  </section>
);

/**
 * A premium page: like Screen, and tells the page whether the tools are locked. Pages that keep
 * records (expenses, staff…) stay readable when locked; `worksOnlyWithPlan` pages (analytics,
 * reports, the agreement) are worked out from the owner's records and show only the lock, as in the app.
 */
export function PremiumScreen({ title, description, worksOnlyWithPlan = false, children }: { title: string; description?: string; worksOnlyWithPlan?: boolean; children: (d: Dashboard, locked: boolean) => React.ReactNode }) {
  const { premiumLocked: locked } = useManage();
  return (
    <Screen title={title} description={description}>
      {(d) => (
        <>
          {locked && <PlanLocked feature={title} records={!worksOnlyWithPlan} />}
          {locked && worksOnlyWithPlan ? null : children(d, locked)}
        </>
      )}
    </Screen>
  );
}

/** In the last 30 days of the free premium: when it ends, and what to do. */
export function TrialBanner() {
  const { plan, isOwner } = useManage();
  if (!isOwner || !plan.trialEnding) return null;
  return (
    <section className="admin-card mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-star/30 bg-warn-bg px-5 py-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-warn" aria-hidden>
        <Sparkles className="size-4" />
      </span>
      <p className="min-w-0 flex-1 text-sm">
        <span className="block font-bold text-ink">Your free premium ends on {dateIN(plan.trialEnd)}</span>
        <span className="block text-muted-2">Premium tools lock then. Free tools keep working and nothing is deleted.</span>
      </p>
      <ButtonLink href="/manage/plans" size="sm" variant="neutral">See plans</ButtonLink>
    </section>
  );
}
