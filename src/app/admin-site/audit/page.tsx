"use client";

import { History } from "lucide-react";
import Link from "@/components/ui/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAdmin } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { CardHead, CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, field, useAdminGet, useNow } from "@/components/admin/ui";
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
  "admin.add": "Added an admin",
  "admin.remove": "Removed an admin",
  "user.edit": "Edited an account",
  "user.delete": "Deleted an account",
  "listing.edit": "Edited a listing",
  "listing.delete": "Deleted a listing",
  "listing.pause": "Paused a listing",
  "listing.resume": "Resumed a listing",
  "listing.mark_rented": "Marked a listing rented",
  "listing.repost": "Reposted a listing",
  "listing.feature": "Featured a listing",
  "listing.unfeature": "Stopped featuring a listing",
  "listing.verified": "Changed a listing’s verified tick",
  "review.delete": "Deleted a review",
  "visit.delete": "Deleted a visit request",
  "case.delete": "Deleted a case",
  "report.delete": "Deleted reports",
  "verification.delete": "Deleted a verification submission",
  "owner_request.delete": "Deleted an owner request",
  "plan_request.delete": "Deleted a plan request",
  "city.add": "Added a city",
  "city.edit": "Edited a city",
  "city.default": "Changed the default city",
  "city.delete": "Deleted a city",
  "page.edit": "Edited a site page",
  "home.edit": "Edited the home page",
  "welcome.edit": "Edited the welcome cards",
  "legal.edit": "Edited the legal pages’ details",
  "greetings.edit": "Edited the WhatsApp messages",
  "field_owner.create": "Added an owner (team)",
  "field_owner.update": "Edited a team-added owner",
  "field_owner.delete": "Removed a team-added owner",
  "field_owner.claim_link": "Made a hand-over link",
  "field_owner.claim_cancel": "Cancelled a hand-over link",
  "qr.create": "Made blank QR codes",
  "qr.assign": "Assigned a QR code to a property",
  "qr.unassign": "Took a QR code off a property",
  "qr.property": "Made a property’s own QR code",
  "field_building.create": "Registered a property (team)",
  "field_building.update": "Edited a team-added property",
  "field_building.delete": "Deleted a team-added property",
  "field_building.repost": "Reposted a team-added property’s rooms",
  "field_building.verified": "Changed a team-added property’s verified tick",
  "field_floor.delete": "Deleted a floor (team)",
  "field_rooms.add": "Added rooms (team)",
  "field_room.update": "Edited a room (team)",
  "field_room.delete": "Deleted a room (team)",
  "field_listing.create": "Added a listing (team)",
  "field_listing.update": "Edited a team-added listing",
  "field_listing.delete": "Deleted a team-added listing",
  "owner_building.edit": "Edited an owner’s property",
  "owner_building.delete": "Deleted an owner’s property",
  "owner_rooms.add": "Added rooms to an owner’s property",
  "owner_room.edit": "Edited an owner’s room",
  "owner_room.delete": "Deleted an owner’s room",
  "owner_room.offer": "Put an owner’s room online",
  "owner_room.withdraw": "Took an owner’s room offline",
  "owner_room.repost": "Reposted an owner’s room",
  "owner_tenant.add": "Added a tenant for an owner",
  "owner_tenant.edit": "Edited an owner’s tenant",
  "owner_tenant.move_out": "Recorded a move-out for an owner",
  "owner_tenant.delete": "Deleted an owner’s tenant record",
};
/** An action not named above still reads as words: "field_listing.pause" → "Field listing: pause". */
const actionText = (a: string) => ACTION[a] ?? a.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Where the thing an entry is about can be opened, by its kind. */
const TARGET: Record<string, (id: string) => [href: string, label: string]> = {
  user: (id) => [`/users?uid=${encodeURIComponent(id)}`, "Open the person"],
  property: (id) => [`/listings?id=${encodeURIComponent(id)}`, "Open the listing"],
  building: (id) => [`/buildings/${encodeURIComponent(id)}`, "Open the property"],
  fieldOwner: (id) => [`/field/owners/${encodeURIComponent(id)}`, "Open the owner"],
  city: () => ["/cities", "Cities"],
  plan: () => ["/plans", "Plans"],
  plan_feature: () => ["/plan-features", "Plan features"],
  planPayment: () => ["/revenue", "Payments"],
  content: (id) => [id.startsWith("home") || id === "welcome" ? "/home-page" : "/content", "Open the editor"],
  page: () => ["/content", "Open the editor"],
};

const yearIN = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { year: "numeric", timeZone: "Asia/Kolkata" });
/** "12 Dec, 3:05 PM" in India time; the year too when it is not this year's, so last December can't pass for this one. */
const when = (ms: number, now: number) =>
  upperMeridiem(
    new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", ...(yearIN(ms) === yearIN(now) ? {} : { year: "numeric" }), hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }),
  );

/** Each entry names who acted; null when that account has no name saved, or is gone. */
type Entry = AuditEntry & { actorName: string | null };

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
      <ul className="mt-1 space-y-0.5 wrap-anywhere">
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
    <p className="mt-1 wrap-anywhere">
      <span className="text-muted-2">From</span> {show(before)} <span className="text-muted-2">to</span> {show(after)}
    </p>
  );
}

function Audit() {
  const me = useAdmin();
  const now = useNow();
  // Other pages link here with ?target=<id> to show the actions on one item.
  const linked = useSearchParams().get("target")?.trim() ?? "";
  const [input, setInput] = useState(linked);
  const [target, setTarget] = useState(linked);
  useEffect(() => {
    const t = setTimeout(() => setTarget(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);
  // Older pages are reached one at a time; the cursors passed are kept so "Newer" can go back.
  const [cursors, setCursors] = useState<{ target: string; after: number[] }>({ target, after: [] });
  const after = cursors.target === target ? cursors.after : [];
  const at = after.at(-1);
  const query = new URLSearchParams({ ...(target ? { targetId: target } : {}), ...(at ? { after: String(at) } : {}) }).toString();
  const { data, error, loading, reload } = useAdminGet<{ items: Entry[]; next: number | null }>(`/audit${query ? `?${query}` : ""}`);
  // While a page loads, the one on screen is still the last one: its "next" is already where we are going.
  // Stepping on from it would queue the same cursor twice, so both buttons wait.
  const older = () => {
    if (loading || !data?.next || at === data.next) return;
    setCursors({ target, after: [...after, data.next] });
  };

  return (
    <>
      <PageHeader title="Audit log" description="Every action taken in this console, newest first." />
      <Field label="Show actions on one listing, property, user, case or payment" hint="Paste its id." className="mb-4 max-w-md">
        <input className={`${field} font-mono`} value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} />
      </Field>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the log: {error}</ErrorCallout>}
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
                  {when(a.at, now)}
                </time>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">{actionText(a.action)}</span>
                    {TARGET[a.targetType] && <Link href={TARGET[a.targetType](a.targetId)[0]} className="text-xs font-bold">{TARGET[a.targetType](a.targetId)[1]}</Link>}
                    <CopyId id={a.targetId} />
                    <span className="text-xs text-muted-2">
                      by{" "}
                      {a.actorId === me.uid ? (
                        "you"
                      ) : (
                        // Who it was, not just "another admin": their name, or with none saved enough of their id to tell two admins apart.
                        <Link href={`/users?uid=${encodeURIComponent(a.actorId)}`} title={a.actorId} className="font-semibold">
                          {a.actorName?.trim() || <>admin <span className="font-mono">{a.actorId.slice(0, 6)}</span></>}
                        </Link>
                      )}
                    </span>
                  </p>
                  <Change before={a.before} after={a.after} />
                  {a.note && <p className="mt-1 text-muted-2">“{a.note}”</p>}
                </div>
              </li>
            ))}
          </ol>
          {(after.length > 0 || data?.next) && (
            <p className="flex items-center justify-between gap-3 border-t border-ink/[0.07] px-5 py-3">
              <Button size="sm" variant="neutral" disabled={loading || after.length === 0} onClick={() => setCursors({ target, after: after.slice(0, -1) })}>Newer</Button>
              <span className="text-xs text-muted-2" aria-live="polite">{loading ? "Loading…" : "50 at a time"}</span>
              <Button size="sm" variant="neutral" disabled={loading || !data?.next} onClick={older}>Older</Button>
            </p>
          )}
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
