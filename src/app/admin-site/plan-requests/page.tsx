"use client";

import { SuperDelete } from "@/components/admin/team/super-delete";
import { CreditCard, Phone } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorCallout, ListSkeleton, PageHeader, Panel, Pill, useAdminGet, useNow } from "@/components/admin/ui";
import { ActivatePlan } from "@/components/admin/team/activate-plan";
import { planName, planText, roleLabel, roleTone } from "@/components/admin/team/labels";
import { ago, dateIN } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import { byPrice, type CatalogPlan } from "@/lib/domain/plan-catalog";
import type { AdminPlanCatalog, AdminPlanRequest } from "@/types/api";

/** Why an activated request is still in the list, and what happens to it next. */
const ACTIVATED_NOTE = {
  clearing: "The owner is told and this request clears itself within 15 minutes.",
  activated: "The owner is told by tomorrow morning. This request stays until they withdraw it in the app: the 15-minute job only clears a request when the plan ends later than it did when they asked.",
} as const;

/** `wanted`: the offered plans with the access they asked for. The app sends only the access, so with several the call settles which. */
function Request({ r, wanted, onDone }: { r: AdminPlanRequest; wanted: CatalogPlan[]; onDone: () => void }) {
  // "more": the team chose to add months to a request that is already activated.
  const [open, setOpen] = useState<"activate" | "more" | null>(null);
  const now = useNow();
  const activated = r.state !== "waiting";
  const form = open === "more" || (open === "activate" && !activated);
  return (
    <Panel
      icon={CreditCard}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Link href={`/users?uid=${encodeURIComponent(r.uid)}&from=plan-requests`} className="text-ink">{r.name || "No name"}</Link>
          <Pill tone={roleTone(r.role)}>{roleLabel(r.role)}</Pill>
          {activated && <Pill tone="green">{r.state === "clearing" ? "Activated · clearing" : "Activated"}</Pill>}
        </span>
      }
      right={r.createdAt && <span className="shrink-0 text-xs text-muted-2">Asked {ago(r.createdAt)}</span>}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted-2">
          Wants {wanted.length > 1 ? "one of " : ""}
          {wanted.length ? (
            wanted.map((p, i) => (
              <span key={p.id}>
                {i > 0 && (i === wanted.length - 1 ? " or " : ", ")}
                <span className="font-semibold text-ink">{p.name}</span> at ₹{p.price} a month
              </span>
            ))
          ) : (
            <span className="font-semibold text-ink">{planName(r.tier)}</span>
          )}
          . Today: {planText(r.current, now)}.
          {r.trialEndsAt !== null && <> Free premium {r.trialEndsAt > now ? "runs until" : "ended on"} {dateIN(r.trialEndsAt)}.</>}
        </p>
        {r.phone && (
          <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 text-sm font-semibold">
            <Phone className="size-3.5" aria-hidden />{formatPhone(r.phone)}
          </a>
        )}
      </div>
      <div className="mt-4 border-t border-ink/[0.07] pt-4">
        {form ? (
          <ActivatePlan uid={r.uid} current={r.current} defaultTier={r.tier} more={open === "more"} onDone={onDone} onCancel={() => setOpen(null)} />
        ) : activated ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[65ch] text-sm text-muted-2">
              <span className="font-semibold text-ink">Already activated{r.activatedAt ? ` ${ago(r.activatedAt)}` : ""}: {planText(r.current, now)}.</span> {ACTIVATED_NOTE[r.state as "clearing" | "activated"]}
            </p>
            <Button size="sm" variant="neutral" onClick={() => setOpen("more")}>Add more months</Button>
          </div>
        ) : (
          <Button size="sm" onClick={() => setOpen("activate")}>Record payment and activate</Button>
        )}
      </div>
      <SuperDelete path={`/plan-requests/${encodeURIComponent(r.uid)}`} what="this request" onDone={onDone} />
    </Panel>
  );
}

export default function PlanRequests() {
  const { data, error, loading, reload } = useAdminGet<{ items: AdminPlanRequest[] }>("/plan-requests");
  const prices = useAdminGet<AdminPlanCatalog>("/plans");
  return (
    <>
      <PageHeader
        title="Plan requests"
        description="Owners asking for a paid plan. Activate once they’ve paid."
      />
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load plan requests: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="No plan requests">Requests appear here when an owner asks for a plan in the app.</EmptyState>
      ) : (
        data?.items.map((r) => <Request key={r.uid} r={r} wanted={prices.data ? byPrice(prices.data.catalog.plans.filter((p) => p.access === r.tier && p.offered)) : []} onDone={reload} />)
      )}
    </>
  );
}
