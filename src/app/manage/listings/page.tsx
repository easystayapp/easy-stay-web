"use client";

import { Bell, BedDouble, Megaphone, Plus } from "lucide-react";
import Link from "next/link";
import { CardHead, EmptyState, Segmented } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { useManage } from "@/components/manage/manage-context";
import { useView } from "@/components/manage/parts";
import { Figure } from "@/components/manage/premium-ui";
import { RowButtons, Table, Toolbar, rupees, td } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { PropertyImage } from "@/components/ui/property-image";
import { useListingActions } from "@/hooks/use-listing-actions";
import { api } from "@/lib/client/api";
import { LISTING_DAYS, MIN_RATINGS_TO_SHOW } from "@/lib/domain/catalog";
import type { OwnerListing } from "@/types/api";

const FILTERS = ["all", "active", "expired", "rented", "paused", "draft"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = { all: "All", active: "Active", expired: "Expired", rented: "Rented", paused: "Paused", draft: "Drafts" };

/** " · 2 beds available" for a PG room that follows a room in Rooms & beds. */
const bedsNote = (l: OwnerListing) => (l.managedInApp && l.type === "pg" && l.availableBeds ? ` · ${l.availableBeds} ${l.availableBeds === 1 ? "bed" : "beds"} available` : "");

function timeLeft(l: OwnerListing): string {
  if (l.status === "active") return l.daysLeft === 1 ? "1 day left" : `${l.daysLeft} days left`;
  if (l.status === "expired") return "Expired";
  if (l.status === "paused") return "Paused";
  if (l.status === "draft") return "Not published";
  return "—";
}

export default function Listings() {
  const { isOwner } = useManage();
  return (
    <AccountScreen title="My listings" description={`What seekers see on EasyStay. Each listing stays live for ${LISTING_DAYS} days; repost anytime.`}>
      {isOwner ? <Body /> : <OwnerOnly title="Listings are the owner’s">The owner of each place you look after lists it on EasyStay. Put a room online from Rooms & beds.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body() {
  const listings = useLoaded(api.myListings);
  const actions = useListingActions(() => void listings.reload());
  const [filter, setFilter] = useView(FILTERS, "all");
  const data = listings.data;
  if (!data) return <LoadNote loaded={listings} what="your listings" />;

  const shown = filter === "all" ? data.items : data.items.filter((l) => l.status === filter);
  const filters = FILTERS.filter((f) => f !== "draft" || data.counts.draft > 0 || filter === "draft");
  const r = data.reminder;
  const reminded = r && data.items.find((l) => l.id === r.propertyId);

  return (
    <>
      <Toolbar>
        <Segmented label="Which listings" options={filters.map((f) => [f, f === "all" ? `All (${data.counts.total})` : FILTER_LABEL[f]] as const)} value={filter} onChange={setFilter} />
        <ButtonLink href="/manage/listings/new" size="sm">
          <Plus aria-hidden /> Add a listing
        </ButtonLink>
      </Toolbar>

      <section className="admin-card mb-4 rounded-2xl p-5">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 md:grid-cols-4">
          <Figure label="Total listings" value={String(data.counts.total)} />
          <Figure label="Active" value={String(data.counts.active)} tone="ok" hint="Seekers can find these" />
          <Figure label="Expired" value={String(data.counts.expired)} hint="Repost to bring them back" />
          <Figure label="Rented" value={String(data.counts.rented)} />
        </dl>
      </section>

      {r && (
        <section className="admin-card mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-warn/20 bg-warn-bg px-5 py-4">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-warn" aria-hidden>
            <Bell className="size-4" />
          </span>
          <p className="min-w-0 flex-1 text-sm">
            <span className="block font-bold">
              {r.propertyTitle} {r.kind === "expires_tomorrow" ? "expires tomorrow" : `expires in ${r.daysLeft} days`}
            </span>
            <span className="block text-muted-2">Is it still available?</span>
          </p>
          <span className="flex gap-2">
            <Button size="sm" variant="neutral" loading={actions.isBusy(r.propertyId, "confirm_available")} onClick={() => void actions.run(r.propertyId, "confirm_available")}>
              Still available
            </Button>
            {reminded && <Button size="sm" onClick={() => actions.ask("mark_rented", reminded)}>Mark as rented</Button>}
          </span>
        </section>
      )}

      {data.items.length === 0 ? (
        <EmptyState title="No listings yet">
          Add your first PG, room or flat. It takes about 2 minutes and stays live for {LISTING_DAYS} days. Rooms you add under Properties can be put online from Rooms & beds.
        </EmptyState>
      ) : (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title={filter === "all" ? "Listings" : `${FILTER_LABEL[filter]} listings`} icon={Megaphone} right={<span className="text-xs text-muted-2">{shown.length}</span>} />
          {shown.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-2">No {FILTER_LABEL[filter].toLowerCase()} listings.</p>
          ) : (
            <>
              {/* Phones: one block per listing, so its actions are in reach without scrolling sideways. */}
              <ul className="divide-y divide-ink/[0.07] md:hidden">
                {shown.map((l) => (
                  <li key={l.id} className="px-5 py-4">
                    <div className="flex items-start gap-3">
                      <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-12 shrink-0 rounded-xl" iconSize={18} />
                      <div className="min-w-0 flex-1 text-sm">
                        <Link href={`/properties/${l.id}`} className="block truncate font-bold text-ink">{l.title}</Link>
                        <span className="block truncate text-muted-2">{l.locality}, {l.city}{bedsNote(l)}</span>
                      </div>
                      <ListingStatusPill status={l.status} blocked={!!l.adminBlockReason} />
                    </div>
                    {l.adminBlockReason && <p className="mt-2 text-sm font-semibold text-brand-dark">{l.adminBlockReason}</p>}
                    <p className="mt-2 text-sm text-muted-2">
                      <span className="font-semibold text-ink tabular-nums">{rupees(l.rent)}</span>/month ·{" "}
                      <Link href={`/manage/listings/${l.id}/stats`} className="font-bold">{l.viewCount} {l.viewCount === 1 ? "view" : "views"}</Link>
                      {l.status !== "rented" && ` · ${timeLeft(l)}`}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5"><RowActions l={l} actions={actions} /></div>
                  </li>
                ))}
              </ul>
              <div className="hidden md:block">
              <Table head={["Listing", "Status", "Rent", "Views", "Rating", "Time left", "Actions"]} min="58rem">
                {shown.map((l) => (
                  <tr key={l.id}>
                    <td className={td("first")}>
                      <div className="flex items-center gap-3">
                        <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-11 shrink-0 rounded-xl" iconSize={18} />
                        <div className="min-w-0">
                          <Link href={`/properties/${l.id}`} className="block max-w-[18rem] truncate font-bold text-ink">{l.title}</Link>
                          <span className="block text-muted-2">
                            {l.locality}, {l.city}
                            {bedsNote(l)}
                          </span>
                          {l.adminBlockReason && <span className="mt-0.5 block max-w-[24rem] font-semibold text-brand-dark">{l.adminBlockReason}</span>}
                        </div>
                      </div>
                    </td>
                    <td className={td()}><ListingStatusPill status={l.status} blocked={!!l.adminBlockReason} /></td>
                    <td className={`${td()} font-semibold tabular-nums`}>{rupees(l.rent)}</td>
                    <td className={`${td()} tabular-nums`}>
                      <Link href={`/manage/listings/${l.id}/stats`} className="font-bold" title="See statistics">{l.viewCount}</Link>
                    </td>
                    <td className={`${td()} tabular-nums`}>
                      {l.rating.count >= MIN_RATINGS_TO_SHOW && l.rating.average != null ? `★ ${l.rating.average.toFixed(1)}` : <span className="text-muted-2">New</span>}
                    </td>
                    <td className={td()}>{timeLeft(l)}</td>
                    <td className={td("last")}>
                      <RowButtons><RowActions l={l} actions={actions} size="xs" /></RowButtons>
                    </td>
                  </tr>
                ))}
              </Table>
              </div>
            </>
          )}
        </section>
      )}
      {actions.dialog}
    </>
  );
}

/** What the owner may do with a listing from here; a room's listing follows the room instead. */
function RowActions({ l, actions, size = "sm" }: { l: OwnerListing; actions: ReturnType<typeof useListingActions>; size?: "sm" | "xs" }) {
  if (l.managedInApp) {
    return size === "xs" ? (
      <ButtonLink href="/manage/rooms" size="xs" variant="neutral" title="This listing follows a room">Manage in Rooms & beds</ButtonLink>
    ) : (
      <Link href="/manage/rooms" className="flex items-center gap-1.5 text-xs font-bold">
        <BedDouble className="size-4 shrink-0" aria-hidden /> Follows a room: open Rooms & beds
      </Link>
    );
  }
  const edit = <ButtonLink href={`/manage/listings/${l.id}/edit`} size={size} variant="neutral">Edit</ButtonLink>;
  if (l.status === "draft") return <ButtonLink href={`/manage/listings/${l.id}/edit`} size={size}>Finish & publish</ButtonLink>;
  const pause = <Button size={size} variant="neutral" loading={actions.isBusy(l.id, "pause")} onClick={() => void actions.run(l.id, "pause")}>Pause</Button>;
  const rented = <Button size={size} variant="soft" onClick={() => actions.ask("mark_rented", l)}>Mark rented</Button>;
  // Blocked by EasyStay: the owner may edit, pause or mark rented, but not bring it back.
  if (l.adminBlockReason) {
    return (
      <>
        {edit}
        {l.status === "active" && pause}
        {l.status !== "rented" && rented}
      </>
    );
  }
  if (l.status === "active") return <>{edit}{pause}{rented}</>;
  if (l.status === "paused") {
    return (
      <>
        {edit}
        <Button size={size} loading={actions.isBusy(l.id, "resume")} onClick={() => void actions.run(l.id, "resume")}>Resume</Button>
        {rented}
      </>
    );
  }
  return (
    <>
      {edit}
      <Button size={size} onClick={() => actions.ask("repost", l)}>Repost</Button>
    </>
  );
}
