"use client";

import { History } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { CardHead, CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, field, useAdminGet } from "@/components/admin/ui";
import type { AuditEntry } from "@/lib/domain/ops";
import { upperMeridiem } from "@/lib/domain/format";

const ACTION: Record<string, string> = {
  "verification.approve": "Approved a verification",
  "verification.reject": "Rejected a verification",
  "listing.hide": "Hid a listing",
  "listing.restore": "Restored a listing",
  "case.acknowledge": "Acknowledged a case",
  "case.resolve": "Resolved a case",
  "case.reject": "Rejected a case",
  "takedown.start": "Started a takedown",
  "user.ban": "Banned an account",
  "user.unban": "Restored an account",
  "health_score.set": "Set a health score",
  "women_first.set": "Recorded a Women-First visit",
  "owner_request.approve": "Approved an owner request",
  "owner_request.reject": "Rejected an owner request",
  "owner_request.stop": "Stopped someone asking to be an owner",
  "owner_request.allow": "Let someone ask to be an owner again",
  "user.block": "Blocked a person",
  "user.unblock": "Unblocked a person",
  "trial.set": "Changed free premium",
  "plan.activate": "Activated a plan",
  "plan.dates": "Changed a plan’s end date",
  "plan.end": "Ended a plan early",
  "plan.create": "Added a plan",
  "plan.update": "Changed a plan",
  "plan.delete": "Deleted a plan",
  "plan_feature.create": "Added a plan feature",
  "plan_feature.update": "Changed a plan feature",
  "plan_feature.delete": "Deleted a plan feature",
  "plan_feature.reorder": "Reordered plan features",
  "plan_feature.reset": "Reset plan features to the suggested list",
  "payment.correct": "Corrected a plan payment",
  "payment.void": "Voided a plan payment",
  "payment.restore": "Restored a plan payment",
  "report.close": "Closed reports",
  "listing.block": "Blocked a listing",
  "listing.unblock": "Unblocked a listing",
  "building.block": "Blocked a property’s listings",
};

const when = (ms: number) =>
  upperMeridiem(new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }));

/** Before → after, readable: plain values as they are, objects as the keys that changed. */
function Change({ before, after }: { before: unknown; after: unknown }) {
  // A time saved as epoch ms (paidOn, trialEndsAt, activeUntil…) reads as an India-time date.
  const show = (v: unknown, key = "") =>
    v === null || v === undefined
      ? "none"
      : typeof v === "number" && v > 1e12 && /(On|At|Until)$/.test(key)
        ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
        : typeof v === "object"
          ? JSON.stringify(v)
          : String(v);
  if (before && after && typeof before === "object" && typeof after === "object") {
    const b = before as Record<string, unknown>;
    const a = after as Record<string, unknown>;
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]));
    if (!keys.length) return null;
    return (
      <ul className="mt-1 space-y-0.5">
        {keys.map((k) => (
          <li key={k}>
            <span className="text-muted-2">{k}:</span> {show(b[k], k)} <span className="text-muted-2">to</span> {show(a[k], k)}
          </li>
        ))}
      </ul>
    );
  }
  if (before === after || (before == null && after == null)) return null;
  return (
    <p className="mt-1">
      <span className="text-muted-2">From</span> {show(before)} <span className="text-muted-2">to</span> {show(after)}
    </p>
  );
}

function Audit() {
  const me = useAdmin();
  // Other pages link here with ?target=<id> to show the actions on one item.
  const linked = useSearchParams().get("target")?.trim() ?? "";
  const [input, setInput] = useState(linked);
  const [target, setTarget] = useState(linked);
  useEffect(() => {
    const t = setTimeout(() => setTarget(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);
  const { data, error, loading } = useAdminGet<{ items: AuditEntry[] }>(`/audit${target ? `?targetId=${encodeURIComponent(target)}` : ""}`);

  return (
    <>
      <PageHeader title="Audit log" description="Every action taken in this console, newest first." />
      <Field label="Show actions on one listing, property, user, case or payment" hint="Paste its id." className="mb-4 max-w-md">
        <input className={`${field} font-mono`} value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} />
      </Field>
      {error && <ErrorCallout>Couldn’t load the log: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : data?.items.length === 0 ? (
        <EmptyState title={target ? "No actions on this id" : "Nothing logged yet"}>
          {target ? "Check the id, or clear the filter to see every action." : "Actions taken in this console appear here."}
        </EmptyState>
      ) : (
        <section className="admin-card overflow-hidden rounded-2xl">
          <CardHead icon={History} title={target ? "Actions on this id" : "Latest actions"} />
          <ol className="divide-y divide-ink/[0.07]">
            {data?.items.map((a) => (
              <li key={a.id} className="grid gap-1 px-5 py-3 text-sm sm:grid-cols-[9rem_1fr]">
                <time dateTime={new Date(a.at).toISOString()} className="text-xs tabular-nums text-muted-2 sm:pt-0.5">
                  {when(a.at)}
                </time>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">{ACTION[a.action] ?? a.action}</span>
                    <CopyId id={a.targetId} />
                    <span className="text-xs text-muted-2">by {a.actorId === me.uid ? "you" : <CopyId id={a.actorId} />}</span>
                  </p>
                  <Change before={a.before} after={a.after} />
                  {a.note && <p className="mt-1 text-muted-2">“{a.note}”</p>}
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Audit />
    </Suspense>
  );
}
