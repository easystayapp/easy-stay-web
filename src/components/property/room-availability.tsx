"use client";

import { MapPin } from "lucide-react";
import Link from "@/components/ui/link";
import { useId, useState, type MouseEvent } from "react";
import { PhotoSlider } from "@/components/property/photo-slider";
import { Button, ButtonLink } from "@/components/ui/button";
import { cx } from "@/lib/client/cx";
import { SHARING_LABEL } from "@/lib/domain/catalog";
import { availabilityLabel, formatRupees } from "@/lib/domain/format";
import type { PropertyPlace, RoomOption } from "@/types/api";

/** A property with more rooms than this starts with the ones that are free. */
const SHOWN_FIRST = 12;

const floorName = (floor: number) => (floor === 0 ? "Ground floor" : `Floor ${floor}`);

const stateOf = (r: RoomOption) =>
  r.status === "full" ? "Full" : r.status === "closed" ? "Not available" : r.freeBeds ? `${r.freeBeds} ${r.freeBeds === 1 ? "bed" : "beds"} free` : "Available";

/** One room: its name, size and rent, and how many of its beds are free. */
function Room({ r, href, current, busy, onPick }: { r: RoomOption; href: string | null; current: boolean; busy: boolean; onPick?: (listingId: string) => void }) {
  const open = r.status === "available";
  // "From 19 Jan" while its tenant is still there; nothing once it can be moved into.
  const when = open && r.availableFrom ? availabilityLabel(new Date(r.availableFrom)) : null;
  const body = (
    <>
      <span className="flex min-w-0 flex-col leading-snug">
        <span className="text-base font-bold break-words">{r.name}</span>
        <span className="text-sm text-muted-foreground">{SHARING_LABEL[r.sharing]}</span>
        {r.rent !== null && <span className="text-sm text-muted-foreground">{formatRupees(r.rent)}/month</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1.5">
        <span className={cx("rounded-full px-2.5 py-1 text-sm leading-none font-bold", open ? "bg-emerald-50 text-emerald-700" : "bg-line-3 text-muted-foreground")}>{stateOf(r)}</span>
        {when && when !== "Available now" && <span suppressHydrationWarning className="text-sm font-semibold text-warn">{when}</span>}
      </span>
    </>
  );
  const box = "flex h-full items-center justify-between gap-3 rounded-2xl border px-4 py-3";
  if (!open || !href) return <div className={cx(box, "border-line-3 bg-surface")}>{body}</div>;
  // Still a link, so it can be opened in a new tab or copied; a plain click changes the page in place.
  const pick = (e: MouseEvent) => {
    if (!onPick || !r.listingId || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (!current) onPick(r.listingId);
  };
  return (
    <Link href={href} scroll={false} prefetch={onPick ? false : null} onClick={pick} aria-current={current ? "true" : undefined} aria-busy={busy || undefined} className={cx(box, busy && "animate-pulse", "text-ink no-underline hover:text-ink", current ? "border-brand bg-blush" : "border-line bg-white hover:border-brand")}>
      {body}
    </Link>
  );
}

/**
 * Every room of the property in a box of its own, under its floor. One that is free opens the page
 * with its rent; `current` is the listing the page is showing. With `onPick` the page changes itself
 * instead of loading again, and `pending` is the listing on its way. Nothing for a listing that stands alone.
 */
export function RoomAvailability({ rooms, path = null, current = null, pending = null, onPick }: {
  rooms: RoomOption[];
  path?: string | null;
  current?: string | null;
  pending?: string | null;
  onPick?: (listingId: string) => void;
}) {
  const [all, setAll] = useState(false);
  const headings = useId();
  if (!rooms.length) return null;
  const marked = pending ?? current;
  const free = rooms.filter((r) => r.status === "available");
  const first = (free.length ? free : rooms).slice(0, SHOWN_FIRST);
  const shown = all || rooms.length <= SHOWN_FIRST ? rooms : rooms.filter((r) => first.includes(r) || (!!r.listingId && r.listingId === marked));
  const floors = [...new Set(shown.map((r) => r.floor))];
  return (
    <section aria-labelledby="availability-heading" className="flex flex-col gap-5 rounded-[22px] border border-line bg-white p-5 shadow-[var(--shadow-card)]">
      <h2 id="availability-heading" className="type-group">Room availability</h2>
      {floors.map((floor) => (
        <section key={floor} aria-labelledby={`${headings}-${floor}`} className="flex flex-col gap-2">
          <h3 id={`${headings}-${floor}`} className="text-sm font-semibold text-muted-2">{floorName(floor)}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {shown.filter((r) => r.floor === floor).map((r) => (
              <li key={r.listingId ?? r.name}>
                <Room r={r} href={path && r.listingId ? `${path}?${new URLSearchParams({ option: r.listingId })}` : null} current={!!r.listingId && r.listingId === marked} busy={!!pending && r.listingId === pending} onPick={onPick} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {rooms.length > SHOWN_FIRST && (all || shown.length < rooms.length) && (
        <Button variant="neutral" size="sm" className="self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer rooms" : `Show all ${rooms.length} rooms`}
        </Button>
      )}
    </section>
  );
}

/** A property none of whose rooms has a page now: what it is, where, and the state of its rooms. */
export function RestingProperty({ p }: { p: PropertyPlace }) {
  return (
    <div className="container-page py-6 md:py-12">
      <article className="mx-auto max-w-2xl">
        <PhotoSlider photos={p.photos} alt={p.name} seed={p.id} priority sizes="(max-width: 703px) 100vw, 672px" className="aspect-[4/3] w-full rounded-[22px]" />
        <h1 className="type-title mt-5">{p.name}</h1>
        {p.place && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-2">
            <MapPin className="size-4 shrink-0 text-brand" aria-hidden /> {p.place}
          </p>
        )}
        <ul className="mt-4 mb-6 flex flex-wrap gap-2 text-sm font-semibold">
          {p.facts.map((f) => <li key={f} className="rounded-full bg-surface px-3 py-1.5">{f}</li>)}
        </ul>
        <RoomAvailability rooms={p.rooms} />
        <section className="mt-6 rounded-[22px] bg-surface p-5">
          <h2 className="type-group">No rooms available right now</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Nothing at this property is free to book at the moment. Check back later, or see what else is free{p.city ? ` in ${p.city}` : ""}.</p>
          <ButtonLink href={p.city ? `/properties?${new URLSearchParams({ city: p.city })}` : "/properties"} size="sm" className="mt-4">Find another room</ButtonLink>
        </section>
      </article>
    </div>
  );
}
