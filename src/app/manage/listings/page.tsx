"use client";

import { Bell, BedDouble, ChevronDown, Megaphone, Plus } from "lucide-react";
import Link from "@/components/ui/link";
import { Fragment, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, EmptyState, Segmented } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { useManage } from "@/components/manage/manage-context";
import { useView } from "@/components/manage/parts";
import { Figure } from "@/components/manage/premium-ui";
import { RowButtons, Table, Toolbar, rupees, td, useWide } from "@/components/manage/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { PropertyImage } from "@/components/ui/property-image";
import { useListingActions } from "@/hooks/use-listing-actions";
import { api } from "@/lib/client/api";
import { MIN_RATINGS_TO_SHOW } from "@/lib/domain/catalog";
import { groupListings } from "@/lib/manage/listing-groups";
import type { OwnerListing } from "@/types/api";
import { listingPath } from "@/lib/domain/slug";

const FILTERS = ["all", "active", "expired", "rented", "paused", "draft"] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABEL: Record<Filter, string> = { all: "All", active: "Active", expired: "Expired", rented: "Rented", paused: "Paused", draft: "Drafts" };
/** The view count opens the listing's statistics: it reads as a figure first, a link second. */
const statsLink = "font-semibold text-ink underline decoration-ink/25 underline-offset-2 hover:text-brand-dark hover:decoration-brand/50";

/** " · 2 beds available" for a PG room that follows a room in Rooms & beds. */
const bedsNote = (l: OwnerListing) => (l.managedInApp && l.type === "pg" && l.availableBeds ? ` · ${l.availableBeds} ${l.availableBeds === 1 ? "bed" : "beds"} available` : "");

/** How long an active listing stays up. The other states are already said by the status itself. */
const timeLeft = (l: OwnerListing) => (l.status === "active" && l.daysLeft != null ? (l.daysLeft === 1 ? "1 day left" : `${l.daysLeft} days left`) : null);
/** Close enough to the end that it is worth a second look. */
const endingSoon = (l: OwnerListing) => l.status === "active" && l.daysLeft != null && l.daysLeft <= 3;
const views = (n: number) => `${n} ${n === 1 ? "view" : "views"}`;
/** "3 rooms: 2 active · 1 rented": where a property's listed rooms stand. */
const roomsSummary = (rooms: OwnerListing[]) =>
  `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}: ${(["active", "paused", "expired", "rented", "draft"] as const)
    .flatMap((st) => {
      const n = rooms.filter((l) => l.status === st).length;
      return n ? [`${n} ${FILTER_LABEL[st].toLowerCase().replace("drafts", "draft")}`] : [];
    })
    .join(" · ")}`;
const ratingOf = (l: OwnerListing) => (l.rating.count >= MIN_RATINGS_TO_SHOW && l.rating.average != null ? `★ ${l.rating.average.toFixed(1)}` : null);

export default function Listings() {
  const { isOwner } = useManage();
  return (
    <AccountScreen title="My listings" description="What seekers see on EasyStay. A listing stays online until you pause it or mark it as rented.">
      {isOwner ? <Body /> : <OwnerOnly title="Listings are the owner’s">The owner of each place you look after lists it on EasyStay. Put a room online from Rooms & beds.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body() {
  const listings = useLoaded(api.myListings);
  const actions = useListingActions(() => void listings.reload());
  const { data: d } = useManage();
  const [filter, setFilter] = useView(FILTERS, "all");
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  // Only the layout in use is built (table from 44rem of room, cards below it).
  const [box, wide] = useWide(44);
  const data = listings.data;
  if (!data) return <LoadNote loaded={listings} what="your listings" />;

  const filters = FILTERS.filter((f) => f !== "draft" || data.counts.draft > 0 || filter === "draft");
  const filterOptions = filters.map((f) => [f, `${FILTER_LABEL[f]} ${f === "all" ? data.counts.total : data.counts[f]}`] as const);
  const r = data.reminder;
  const reminded = r && data.items.find((l) => l.id === r.propertyId);

  // One entry per property: a room's listing sits under its property, by the room's name.
  const all = groupListings(data.items, d);
  const groups = all.map((g) => ({ ...g, all: g.rows, rows: filter === "all" ? g.rows : g.rows.filter((x) => x.l.status === filter) })).filter((g) => g.rows.length > 0);
  type Group = (typeof groups)[number];
  // A property's rooms are folded under it: its row says where they stand. A filter opens them,
  // since the rooms are then what was asked for. `toggled` holds the ones the owner flipped.
  const isOpen = (g: Group) => (filter !== "all") !== toggled.has(g.key);
  const toggle = (g: Group) =>
    setToggled((cur) => {
      const next = new Set(cur);
      if (!next.delete(g.key)) next.add(g.key);
      return next;
    });

  /** The property a group of rooms belongs to, and where its rooms stand. */
  const groupHead = (g: Group) => {
    const first = g.all[0].l;
    return (
      <>
        <button
          type="button"
          aria-expanded={isOpen(g)}
          onClick={() => toggle(g)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <ChevronDown aria-hidden className={`size-4 shrink-0 text-muted-2 transition-transform ${isOpen(g) ? "" : "-rotate-90"}`} />
          <PropertyImage src={first.coverUrl} alt="" seed={g.key} className="size-11 shrink-0 rounded-xl" iconSize={18} />
          <span className="min-w-0 flex-1 text-sm">
            <span className="block truncate font-bold text-ink">{g.name}</span>
            <span className="block truncate text-muted-2">{first.locality}, {first.city} · {roomsSummary(g.all.map((x) => x.l))}</span>
          </span>
          <span className="sr-only">{isOpen(g) ? "Hide rooms" : "Show rooms"}</span>
        </button>
        <ButtonLink href="/manage/rooms" size="xs" variant="neutral" className="shrink-0" title="Rooms are changed from Rooms & beds">
          <BedDouble aria-hidden /> <span className="max-sm:sr-only">Rooms & beds</span>
        </ButtonLink>
      </>
    );
  };

  /** One listing on a phone; `room` names it when it sits under its property. */
  const card = (l: OwnerListing, room: string | null) => (
    <>
      <div className="flex items-start gap-3">
        {room === null && <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-12 shrink-0 rounded-xl" iconSize={18} />}
        <div className="min-w-0 flex-1 text-sm">
          <Link href={listingPath(l)} className="block truncate font-bold text-ink">{room ?? l.title}</Link>
          {room === null ? <span className="block truncate text-muted-2">{l.locality}, {l.city}{bedsNote(l)}</span> : bedsNote(l) && <span className="block truncate text-muted-2">{bedsNote(l).slice(3)}</span>}
        </div>
        <ListingStatusPill status={l.status} blocked={!!l.adminBlockReason} />
      </div>
      {l.adminBlockReason && <p className="mt-2 text-sm font-semibold text-brand-dark">{l.adminBlockReason}</p>}
      <p className="mt-2 text-sm text-muted-2">
        <span className="font-semibold text-ink tabular-nums">{rupees(l.rent)}</span>/month ·{" "}
        {l.status === "draft" ? "Not published yet" : <Link href={`/manage/listings/${l.id}/stats`} className={statsLink}>{views(l.viewCount)}</Link>}
        {ratingOf(l) && ` · ${ratingOf(l)}`}
        {timeLeft(l) && <> · <span className={endingSoon(l) ? "font-semibold text-warn" : ""}>{timeLeft(l)}</span></>}
      </p>
      <div className="mt-3 flex flex-wrap gap-1.5"><RowActions l={l} actions={actions} grouped={room !== null} /></div>
    </>
  );

  /** One listing in the table. */
  const row = (l: OwnerListing, room: string | null) => (
    <tr key={l.id}>
      <td className={`${td("first")} min-w-[14rem]`}>
        {room === null ? (
          <div className="flex items-center gap-3">
            <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-11 shrink-0 rounded-xl" iconSize={18} />
            <div className="min-w-0">
              <Link href={listingPath(l)} className="line-clamp-2 max-w-[20rem] font-bold text-ink hover:text-brand-dark">{l.title}</Link>
              <span className="block text-muted-2">
                {l.locality}, {l.city}
                {bedsNote(l)}
              </span>
              {l.adminBlockReason && <span className="mt-0.5 block max-w-[24rem] font-semibold text-brand-dark">{l.adminBlockReason}</span>}
            </div>
          </div>
        ) : (
          // Indented past the property's photo, so the rooms read as its own.
          <div className="min-w-0 pl-14">
            <Link href={listingPath(l)} className="font-bold text-ink hover:text-brand-dark">{room}</Link>
            {bedsNote(l) && <span className="block text-muted-2">{bedsNote(l).slice(3)}</span>}
            {l.adminBlockReason && <span className="mt-0.5 block max-w-[24rem] font-semibold text-brand-dark">{l.adminBlockReason}</span>}
          </div>
        )}
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        <ListingStatusPill status={l.status} blocked={!!l.adminBlockReason} />
        {timeLeft(l) && <span className={`mt-1 block text-xs ${endingSoon(l) ? "font-semibold text-warn" : "text-muted-2"}`}>{timeLeft(l)}</span>}
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        <span className="font-semibold tabular-nums">{rupees(l.rent)}</span>
        <span className="block text-xs text-muted-2">a month</span>
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        {/* Nobody has seen a draft, so it has no figures to open. */}
        {l.status === "draft" ? (
          <span className="text-xs text-muted-2">Not published yet</span>
        ) : (
          <>
            <Link href={`/manage/listings/${l.id}/stats`} className={`${statsLink} tabular-nums`} title="See statistics">{views(l.viewCount)}</Link>
            <span className="mt-1 block text-xs text-muted-2 tabular-nums">{ratingOf(l) ?? "No ratings yet"}</span>
          </>
        )}
      </td>
      <td className={td("last")}>
        <RowButtons><RowActions l={l} actions={actions} size="xs" grouped={room !== null} /></RowButtons>
      </td>
    </tr>
  );

  return (
    <>
      <Toolbar>
        {/* Six filters don't fit across a phone: there they are a dropdown, beside the button. */}
        <span className="min-w-0 max-w-full max-md:hidden"><Segmented label="Which listings" options={filterOptions} value={filter} onChange={setFilter} /></span>
        <span className="flex w-full items-center gap-2 md:w-auto">
          <span className="min-w-0 flex-1 md:hidden"><Select aria-label="Which listings" value={filter} onChange={setFilter} options={filterOptions} /></span>
          <ButtonLink href="/manage/listings/new" size="sm" className="shrink-0">
            <Plus aria-hidden /> Add a listing
          </ButtonLink>
        </span>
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
          {/* A basis, so on a phone the buttons drop below the question instead of squeezing it to a word a line. */}
          <p className="min-w-0 flex-1 basis-48 text-sm">
            <span className="block font-bold">
              {r.propertyTitle} {r.kind === "expires_tomorrow" ? "expires tomorrow" : `expires in ${r.daysLeft} days`}
            </span>
            <span className="block text-muted-2">Is it still available?</span>
          </p>
          <span className="flex gap-2 max-sm:w-full">
            <Button size="sm" variant="neutral" className="max-sm:flex-1" loading={actions.isBusy(r.propertyId, "confirm_available")} onClick={() => void actions.run(r.propertyId, "confirm_available")}>
              Still available
            </Button>
            {reminded && <Button size="sm" className="max-sm:flex-1" onClick={() => actions.ask("mark_rented", reminded)}>Mark as rented</Button>}
          </span>
        </section>
      )}

      {data.items.length === 0 ? (
        <EmptyState title="No listings yet">
          Add your first PG, room or flat. It takes about 2 minutes and stays online until you take it off. Rooms you add under Properties can be put online from Rooms & beds.
        </EmptyState>
      ) : (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title={filter === "all" ? "Listings" : `${FILTER_LABEL[filter]} listings`} icon={Megaphone} right={<span className="text-xs text-muted-2">{groups.reduce((n, g) => n + g.rows.length, 0)}</span>} />
          {groups.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-2">No {FILTER_LABEL[filter].toLowerCase()} listings.</p>
          ) : (
            <div ref={box} className="@container">
              {/* A narrow column: one block per listing, so its actions are in reach without scrolling sideways. */}
              {!wide && (
                <ul className="divide-y divide-ink/[0.07]">
                  {groups.map((g) =>
                    g.name === null ? (
                      <li key={g.key} className="px-5 py-4">{card(g.rows[0].l, null)}</li>
                    ) : (
                      <li key={g.key}>
                        <div className="flex items-start gap-3 bg-ink/[0.025] px-5 py-3">{groupHead(g)}</div>
                        {isOpen(g) && (
                          <ul className="divide-y divide-ink/[0.07] border-t border-ink/[0.07]">
                            {g.rows.map(({ l, room }) => (
                              <li key={l.id} className="py-4 pr-5 pl-8">{card(l, room)}</li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ),
                  )}
                </ul>
              )}
              {/* Five columns, so the actions stay on screen at laptop width: how long is left sits under the status, the rating under the views. */}
              {wide && (
                <div>
                <Table head={["Listing", "Status", "Rent", "Views", "Actions"]} min="40rem">
                  {groups.map((g) =>
                    g.name === null ? (
                      row(g.rows[0].l, null)
                    ) : (
                      <Fragment key={g.key}>
                        <tr className="bg-ink/[0.025]">
                          <td colSpan={5} className="px-5 py-3">
                            <div className="flex items-center gap-3">{groupHead(g)}</div>
                          </td>
                        </tr>
                        {isOpen(g) && g.rows.map(({ l, room }) => row(l, room))}
                      </Fragment>
                    ),
                  )}
                </Table>
                </div>
              )}
            </div>
          )}
        </section>
      )}
      {actions.dialog}
    </>
  );
}

/** What the owner may do with a listing from here; a room's listing follows the room instead. */
function RowActions({ l, actions, size = "sm", grouped = false }: { l: OwnerListing; actions: ReturnType<typeof useListingActions>; size?: "sm" | "xs"; grouped?: boolean }) {
  // A row's one main action is soft in the table and solid in a phone's block; the rest are neutral.
  const main = size === "xs" ? "soft" : "primary";
  if (l.managedInApp) {
    return (
      <>
        {/* Under its property, the property's row already links there. */}
        {!grouped && (
          <ButtonLink href="/manage/rooms" size={size} variant="neutral" title="This listing follows a room: it is changed from Rooms & beds">
            <BedDouble aria-hidden /> Manage in Rooms & beds
          </ButtonLink>
        )}
      </>
    );
  }
  const edit = <ButtonLink href={`/manage/listings/${l.id}/edit`} size={size} variant="neutral">Edit</ButtonLink>;
  if (l.status === "draft") return <ButtonLink href={`/manage/listings/${l.id}/edit`} size={size} variant={main}>Finish & publish</ButtonLink>;
  const pause = <Button size={size} variant="neutral" loading={actions.isBusy(l.id, "pause")} onClick={() => void actions.run(l.id, "pause")}>Pause</Button>;
  const rented = <Button size={size} variant={l.status === "active" ? "soft" : "neutral"} onClick={() => actions.ask("mark_rented", l)}>Mark rented</Button>;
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
        <Button size={size} variant={main} loading={actions.isBusy(l.id, "resume")} onClick={() => void actions.run(l.id, "resume")}>Resume</Button>
        {rented}
      </>
    );
  }
  return (
    <>
      {edit}
      <Button size={size} variant={main} onClick={() => actions.ask("repost", l)}>Repost</Button>
    </>
  );
}
