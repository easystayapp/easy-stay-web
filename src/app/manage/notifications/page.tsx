"use client";

import { CalendarClock, Clock, TriangleAlert } from "lucide-react";
import { CardHead, EmptyState } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { Button, ButtonLink } from "@/components/ui/button";
import { useListingActions } from "@/hooks/use-listing-actions";
import { api } from "@/lib/client/api";
import { LISTING_DAYS } from "@/lib/domain/catalog";
import { addDays, dayKey } from "@/lib/domain/time";
import type { ReminderItem } from "@/types/api";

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
    <AccountScreen title="Notifications" description="Reminders about listings that are about to expire, or already have.">
      {isOwner ? <Body /> : <OwnerOnly title="Listing reminders reach the owner">The owner of each place hears when its listing is about to expire.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body() {
  const loaded = useLoaded(loadReminders);
  const actions = useListingActions(() => void loaded.reload());
  const data = loaded.data;
  if (!data) return <LoadNote loaded={loaded} what="your notifications" />;
  const groups = GROUPS.map((g) => ({ g, list: data.items.filter((i) => groupOf(i.at) === g) })).filter((x) => x.list.length > 0);

  return (
    <>
      <section className="admin-card mb-4 rounded-2xl p-5">
        <h2 className="text-sm font-bold">Every listing’s {LISTING_DAYS} days</h2>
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

      {groups.length === 0 ? (
        <EmptyState title="You’re all caught up">We’ll remind you 3 days and 1 day before a listing expires.</EmptyState>
      ) : (
        groups.map(({ g, list }) => (
          <section key={g} className="admin-card mb-4 rounded-2xl">
            <CardHead title={g} icon={CalendarClock} right={<span className="text-xs text-muted-2">{list.length}</span>} />
            <ul className="divide-y divide-ink/[0.07]">
              {list.map((n) => {
                const l = data.listings.find((x) => x.id === n.propertyId);
                const Icon = n.kind === "expired" ? TriangleAlert : n.kind === "expires_tomorrow" ? Clock : CalendarClock;
                return (
                  <li key={n.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
                    <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${n.kind === "expired" ? "bg-warn-bg text-warn" : "bg-blush text-brand"}`} aria-hidden>
                      <Icon className="size-4" />
                    </span>
                    <p className="min-w-[14rem] flex-1 text-sm">
                      <strong>{n.propertyTitle}</strong> {says(n)}
                    </p>
                    <span className="flex flex-wrap gap-2">
                      {l && n.kind === "expired" && l.status === "expired" && !l.adminBlockReason && <Button size="sm" onClick={() => actions.ask("repost", l)}>Repost</Button>}
                      {l && n.kind === "expiring" && l.status === "active" && (
                        <>
                          <Button size="sm" variant="neutral" loading={actions.isBusy(l.id, "confirm_available")} onClick={() => void actions.run(l.id, "confirm_available")}>Still available</Button>
                          <Button size="sm" variant="soft" onClick={() => actions.ask("mark_rented", l)}>Mark as rented</Button>
                        </>
                      )}
                      {l && n.kind === "expires_tomorrow" && l.status === "active" && <ButtonLink href={`/manage/listings/${l.id}/stats`} size="sm" variant="neutral">View statistics</ButtonLink>}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {actions.dialog}
    </>
  );
}
