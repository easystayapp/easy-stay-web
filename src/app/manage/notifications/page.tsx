"use client";

import { Bell, CalendarClock, Clock, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { CardHead, EmptyState } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useLive, useManage } from "@/components/manage/manage-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { useListingActions } from "@/hooks/use-listing-actions";
import { api } from "@/lib/client/api";
import { LISTING_DAYS } from "@/lib/domain/catalog";
import { addDays, dayKey } from "@/lib/domain/time";
import { makeStayRepo } from "@/lib/stay/client";
import { type InboxNotice, inboxHref } from "@/lib/stay/stay";
import type { ReminderItem } from "@/types/api";
import { upperMeridiem } from "@/lib/domain/format";

const GROUPS = ["Today", "Yesterday", "Earlier"] as const;
function groupOf(at: string): (typeof GROUPS)[number] {
  const k = dayKey(new Date(at));
  const now = new Date();
  return k === dayKey(now) ? "Today" : k === dayKey(addDays(now, -1)) ? "Yesterday" : "Earlier";
}

const loadReminders = () => Promise.all([api.notifications(), api.myListings()]).then(([n, l]) => ({ items: n.items, listings: l.items }));

const says = (n: ReminderItem) =>
  n.kind === "expired"
    ? "has expired and is hidden from search."
    : n.kind === "expires_tomorrow"
      ? "expires tomorrow. Repost it to keep receiving enquiries."
      : `expires in ${n.daysLeft} days. Is it still available?`;

export default function Notifications() {
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Notifications" description="What EasyStay told you about rent, tenants and complaints, and reminders about listings that are about to expire.">
      <div className="max-w-3xl">
        <Sent />
        {isOwner ? <Body /> : <OwnerOnly title="Listing reminders reach the owner">The owner of each place hears when its listing is about to expire.</OwnerOnly>}
      </div>
    </AccountScreen>
  );
}

const when = (ms: number) => upperMeridiem(new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));

/**
 * What EasyStay sent this person, the same list as the app's notification screen: a tenant says
 * they paid, rent that came due, a new complaint or reply, a move-out notice, a plan change…
 * Seeing the list marks it read (the header bell counts the unread ones).
 */
function Sent() {
  const { uid } = useManage();
  const repo = useMemo(() => makeStayRepo(), []);
  const { data } = useLive<InboxNotice[]>((onData) => repo.observeInbox(uid, onData), uid);
  const unread = useMemo(() => (data ?? []).filter((n) => !n.read).map((n) => n.id), [data]);
  useEffect(() => {
    if (unread.length > 0) void repo.markInboxRead(uid, unread).catch(() => {});
  }, [repo, uid, unread]);

  if (data === null) return <div className="admin-card mb-4 h-24 animate-pulse rounded-2xl" role="status" aria-label="Loading notifications" />;
  return (
    <section className="admin-card mb-4 rounded-2xl">
      <CardHead title="From EasyStay" icon={Bell} right={data.length > 0 ? <span className="text-xs text-muted-2">{data.length}</span> : undefined} />
      {data.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-2">Nothing yet. You’re told here when a tenant says they paid, raises a complaint or gives notice.</p>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {data.map((n) => {
            const href = inboxHref(n, true);
            const text = (
              <>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-blush text-brand" aria-hidden>
                  <Bell className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <strong className="text-sm">{n.title || "EasyStay"}</strong>
                    <span className="text-xs text-muted-2">{when(n.at)}</span>
                  </span>
                  <span className="block text-sm text-muted-2">{n.body}</span>
                </span>
              </>
            );
            return (
              <li key={n.id}>
                {href ? (
                  <Link href={href} className="flex items-start gap-3 px-5 py-3.5 text-ink no-underline hover:bg-ink/[0.03] hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                    {text}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3 px-5 py-3.5">{text}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Body() {
  const loaded = useLoaded(loadReminders);
  const actions = useListingActions(() => void loaded.reload());
  const data = loaded.data;
  if (!data) return <LoadNote loaded={loaded} what="your notifications" />;
  const groups = GROUPS.map((g) => ({ g, list: data.items.filter((i) => groupOf(i.at) === g) })).filter((x) => x.list.length > 0);

  const total = groups.reduce((n, x) => n + x.list.length, 0);

  return (
    <>
      {groups.length === 0 ? (
        <EmptyState title="You’re all caught up">We’ll remind you 3 days and 1 day before a listing expires.</EmptyState>
      ) : (
        <section className="admin-card mb-4 overflow-hidden rounded-2xl">
          <CardHead title="Listing reminders" icon={CalendarClock} right={<span className="text-xs text-muted-2">{total}</span>} />
          {groups.map(({ g, list }) => (
            <div key={g}>
              <h3 className="border-y border-ink/[0.07] bg-ink/[0.025] px-5 py-1.5 text-xs font-bold text-muted-2">{g}</h3>
              <ul className="divide-y divide-ink/[0.07]">
                {list.map((n) => {
                  const l = data.listings.find((x) => x.id === n.propertyId);
                  const Icon = n.kind === "expired" ? TriangleAlert : n.kind === "expires_tomorrow" ? Clock : CalendarClock;
                  return (
                    <li key={n.id} className="flex items-start gap-3 px-5 py-3.5">
                      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${n.kind === "expired" ? "bg-warn-bg text-warn" : "bg-blush text-brand"}`} aria-hidden>
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">
                          <strong>{n.propertyTitle}</strong> {says(n)}
                        </p>
                        <span className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
                          {l && n.kind === "expired" && l.status === "expired" && !l.adminBlockReason && <Button size="xs" variant="soft" onClick={() => actions.ask("repost", l)}>Repost</Button>}
                          {l && n.kind === "expiring" && l.status === "active" && (
                            <>
                              <Button size="xs" variant="soft" loading={actions.isBusy(l.id, "confirm_available")} onClick={() => void actions.run(l.id, "confirm_available")}>Still available</Button>
                              <Button size="xs" variant="neutral" onClick={() => actions.ask("mark_rented", l)}>Mark as rented</Button>
                            </>
                          )}
                          {l && n.kind === "expires_tomorrow" && l.status === "active" && <ButtonLink href={`/manage/listings/${l.id}/stats`} size="xs" variant="neutral">View statistics</ButtonLink>}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      )}

      {/* How the reminders above come about. */}
      <section className="admin-card mb-4 rounded-2xl p-5">
        <h2 className="text-sm font-bold">How listing reminders work</h2>
        <p className="mt-1 text-xs text-muted-2">A listing stays live for {LISTING_DAYS} days. You’re reminded 3 days and 1 day before it ends; repost it to keep it in search.</p>
        <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          <span className="w-[80%] bg-ok/70" />
          <span className="w-[14%] bg-star" />
          <span className="flex-1 bg-brand" />
        </div>
        <ol className="mt-2 flex justify-between text-xs text-muted-2">
          <li>Day 1<br />Live</li>
          <li className="text-center">Day 12–14<br />Reminders</li>
          <li className="text-right">Day {LISTING_DAYS}<br />Expires</li>
        </ol>
      </section>
      {actions.dialog}
    </>
  );
}
