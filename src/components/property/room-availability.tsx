import { MapPin } from "lucide-react";
import Link from "@/components/ui/link";
import type { MouseEvent } from "react";
import { PhotoSlider } from "@/components/property/photo-slider";
import { ButtonLink } from "@/components/ui/button";
import { cx } from "@/lib/client/cx";
import { SHARING_LABEL } from "@/lib/domain/catalog";
import { formatRupees } from "@/lib/domain/format";
import type { PropertyPlace, RoomOption } from "@/types/api";

const rents = (r: RoomOption) =>
  r.rentFrom === null ? "" : r.rentTo !== null && r.rentTo > r.rentFrom ? `${formatRupees(r.rentFrom)} to ${formatRupees(r.rentTo)}/month` : `${formatRupees(r.rentFrom)}/month`;

function Option({ r, href, current, busy, onPick }: { r: RoomOption; href: string | null; current: boolean; busy: boolean; onPick?: (listingId: string) => void }) {
  const open = r.status === "available";
  const body = (
    <>
      <span className="flex min-w-0 flex-col leading-snug">
        <span className="text-[15px] font-bold">{SHARING_LABEL[r.sharing]}</span>
        <span className="text-[13px] text-muted-foreground">{open ? rents(r) : r.status === "full" ? "All taken" : "Not offered right now"}</span>
      </span>
      <span className={cx("shrink-0 rounded-full px-2.5 py-1 text-[11px] leading-none font-bold", open ? "bg-emerald-50 text-emerald-700" : "bg-line-3 text-muted-foreground")}>
        {open ? `${r.free} ${r.unit}${r.free === 1 ? "" : "s"} free` : r.status === "full" ? "Full" : "Not available"}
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
 * What the property has free, by sharing or flat size (no room numbers). One that is free opens the
 * page with its rent; `current` is the one the page is showing. With `onPick` the page changes itself
 * instead of loading again, and `pending` is the listing on its way. Nothing for a listing that stands alone.
 */
export function RoomAvailability({ rooms, path = null, current = null, pending = null, onPick }: {
  rooms: RoomOption[];
  path?: string | null;
  current?: RoomOption["sharing"] | null;
  pending?: string | null;
  onPick?: (listingId: string) => void;
}) {
  if (!rooms.length) return null;
  return (
    <section aria-labelledby="availability-heading" className="flex flex-col gap-4 rounded-[22px] border border-line bg-white p-5 shadow-[var(--shadow-card)]">
      <h2 id="availability-heading" className="text-lg font-extrabold">Room availability</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {rooms.map((r) => (
          <li key={r.sharing}>
            <Option r={r} href={path && r.listingId ? `${path}?${new URLSearchParams({ option: r.listingId })}` : null} current={pending ? r.listingId === pending : r.sharing === current} busy={!!pending && r.listingId === pending} onPick={onPick} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A property none of whose rooms has a page now: what it is, where, and the state of its rooms. */
export function RestingProperty({ p }: { p: PropertyPlace }) {
  return (
    <div className="container-page py-6 md:py-12">
      <article className="mx-auto max-w-2xl">
        <PhotoSlider photos={p.photos} alt={p.name} seed={p.id} priority sizes="(max-width: 703px) 100vw, 672px" className="aspect-[4/3] w-full rounded-[22px]" />
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight">{p.name}</h1>
        {p.place && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-2">
            <MapPin className="size-4 shrink-0 text-brand" aria-hidden /> {p.place}
          </p>
        )}
        <ul className="mt-4 mb-6 flex flex-wrap gap-2 text-[13px] font-semibold">
          {p.facts.map((f) => <li key={f} className="rounded-full bg-surface px-3 py-1.5">{f}</li>)}
        </ul>
        <RoomAvailability rooms={p.rooms} />
        <section className="mt-6 rounded-[22px] bg-surface p-5">
          <h2 className="font-extrabold">No rooms available right now</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Nothing at this property is free to book at the moment. Check back later, or see what else is free{p.city ? ` in ${p.city}` : ""}.</p>
          <ButtonLink href={p.city ? `/properties?${new URLSearchParams({ city: p.city })}` : "/properties"} size="sm" className="mt-4">Find another room</ButtonLink>
        </section>
      </article>
    </div>
  );
}
