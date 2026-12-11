"use client";

import { Phone } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorCallout, ListSkeleton, PageHeader, Panel, Pill, useAdminGet, useNow } from "@/components/admin/ui";
import { ActivatePlan } from "@/components/admin/team/activate-plan";
import { planName, planText, roleLabel, roleTone } from "@/components/admin/team/labels";
import { ago } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import { PLAN_PRICE, type PlanTier } from "@/lib/domain/plans";
import type { AdminPlanRequest } from "@/types/api";

function Request({ r, onDone }: { r: AdminPlanRequest; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const now = useNow();
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-extrabold">
            <Link href={`/users?uid=${encodeURIComponent(r.uid)}`} className="text-ink">{r.name || "No name"}</Link>
            <Pill tone={roleTone(r.role)}>{roleLabel(r.role)}</Pill>
          </h2>
          <p className="mt-0.5 text-sm text-muted-2">
            Wants <span className="font-bold text-ink">{planName(r.tier)}</span>
            {PLAN_PRICE[r.tier as PlanTier] && <> at ₹{PLAN_PRICE[r.tier as PlanTier]} a month</>}. Today: {planText(r.current, now)}.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-2">
          {r.createdAt && <span>Asked {ago(r.createdAt)}</span>}
          {r.phone && (
            <a href={`tel:${r.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 text-sm font-semibold">
              <Phone className="size-3.5" aria-hidden />{formatPhone(r.phone)}
            </a>
          )}
        </div>
      </div>
      <div className="mt-4 border-t border-ink/[0.07] pt-4">
        {open ? (
          <ActivatePlan uid={r.uid} current={r.current} defaultTier={r.tier} onDone={onDone} />
        ) : (
          <Button size="sm" onClick={() => setOpen(true)}>Record payment and activate</Button>
        )}
      </div>
    </Panel>
  );
}

export default function PlanRequests() {
  const { data, error, loading, reload } = useAdminGet<{ items: AdminPlanRequest[] }>("/plan-requests");
  return (
    <>
      <PageHeader
        title="Plan requests"
        description={<>Owners who tapped Ask for Premium or Multi-user, oldest first. Activate once the payment arrives; the owner is told within 15 minutes and the request clears itself. To activate without a request, open the owner from <Link href="/users">Users</Link>.</>}
      />
      {error && <ErrorCallout>Couldn’t load plan requests: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton />
      ) : data?.items.length === 0 ? (
        <EmptyState title="No plan requests">Requests appear here when an owner asks for a plan in the app.</EmptyState>
      ) : (
        data?.items.map((r) => <Request key={r.uid} r={r} onDone={reload} />)
      )}
    </>
  );
}
