"use client";

import { Heart, MapPin, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useSaved } from "@/hooks/use-saved";
import { PhotoSlider } from "@/components/property/photo-slider";
import { CardSafetyRow, FreshnessLabel, VerifiedTick } from "@/components/property/safety-badges";
import { PropertyImage } from "@/components/ui/property-image";
import { RatingPill, Tag } from "@/components/ui/primitives";
import { cx } from "@/lib/client/cx";
import { areaName } from "@/lib/domain/landing";
import { AMENITY_LABEL, FURNISHING_LABEL, GENDER_LABEL, PROPERTY_TYPE_SHORT } from "@/lib/domain/catalog";
import type { PropertyCard as Card } from "@/types/api";
import { availabilityLabel, formatRupees } from "@/lib/domain/format";
import { listingPath } from "@/lib/domain/slug";

export function cardTags(p: Card): string {
  return [
    p.furnishing ? FURNISHING_LABEL[p.furnishing] : null,
    ...p.amenities.filter((a) => a !== "attached_bath").map((a) => AMENITY_LABEL[a]),
    p.food ? "Food" : null,
    GENDER_LABEL[p.availableFor],
  ]
    .filter(Boolean)
    .join(" · ");
}

export function SaveButton({ id, className }: { id: string; className?: string }) {
  const { isSaved, toggle } = useSaved();
  const saved = isSaved(id);
  return (
    <button
      type="button"
      aria-label={saved ? "Remove from saved" : "Save property"}
      aria-pressed={saved}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void toggle(id);
      }}
      className={cx(
        "flex size-10 items-center justify-center rounded-full bg-white/95 text-brand shadow-[0_2px_8px_rgba(30,27,31,0.12)] transition-transform active:scale-90",
        className,
      )}
    >
      <Heart aria-hidden className={cx("size-[18px]", saved && "fill-brand")} strokeWidth={2.2} />
    </button>
  );
}

/** "3 rooms available" on a card that stands for a property's rooms; "Room 102" on one room's own card. */
export function roomsNote(p: Pick<Card, "rooms" | "room" | "type">): string | null {
  if (!p.rooms) return p.room;
  const noun = p.type === "flat" ? "flat" : "room";
  return `${p.rooms.count} ${p.rooms.count === 1 ? noun : `${noun}s`} available`;
}
/** The lowest rent among a property's rooms, with "From" when they differ. */
const rentOf = (p: Pick<Card, "rooms" | "rent">) => ({ rent: p.rooms?.rentFrom ?? p.rent, from: !!p.rooms && p.rooms.rentTo > p.rooms.rentFrom });

function Rent({ rent, from = false, size = "md" }: { rent: number; from?: boolean; size?: "md" | "lg" }) {
  return (
    <span className={cx("font-extrabold text-brand", size === "lg" ? "text-lg" : "text-[17px]")}>
      {from && <span className="text-xs font-semibold text-muted-foreground">From </span>}
      {formatRupees(rent)}
      <span className="text-xs font-semibold text-muted-foreground">/month</span>
    </span>
  );
}

/**
 * Grid card used on web home, results and mobile results.
 *
 * The card itself is not a link (a link can't hold the save button or a photo scroller). Its
 * title is the link, stretched over the whole card; the photos sit above that with a link of
 * their own (so a swipe still scrolls them and a tap or long-press still opens the place), which
 * is kept away from the keyboard and screen readers: for them the title link is the one way in.
 */
export function PropertyCard({ p, imageHeight = "h-[180px]", priority = false }: { p: Card; imageHeight?: string; /** One of the first cards on the page: load its photo at once. */ priority?: boolean }) {
  const avail = availabilityLabel(p.availableFrom ? new Date(p.availableFrom) : null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const href = listingPath(p);
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="lift group relative flex h-full flex-col overflow-hidden rounded-[20px] border border-line bg-white text-ink shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]"
    >
      <div className={cx("relative shrink-0", imageHeight)}>
        <Link href={href} tabIndex={-1} aria-hidden="true" prefetch={false} draggable={false} className="relative z-10 block size-full">
          <PhotoSlider photos={p.photos} alt={p.title} seed={p.id} className="size-full" playing={hovered || focused} priority={priority} />
        </Link>
        {/* Info, not an action: flat translucent label with a status dot */}
        <span className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
          {p.featured && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white py-1 pr-2.5 pl-2 text-[11px] leading-none font-bold text-brand-dark shadow-sm">
              <Sparkles aria-hidden className="size-3" />
              Featured
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/55 py-1 pr-2.5 pl-2 text-[11px] leading-none font-semibold text-white backdrop-blur-sm">
            <span
              aria-hidden
              className={cx("size-1.5 rounded-full", avail === "Available now" ? "bg-emerald-400" : "bg-amber-400")}
            />
            {avail}
          </span>
        </span>
        {/* Action: solid round button that reacts to hover and press */}
        <SaveButton
          id={p.id}
          className="absolute top-2.5 right-2.5 z-20 size-8 transition-transform hover:scale-110 [&_svg]:size-4"
        />
      </div>
      {/* Fills the card, so cards in a row are the same height with the price on the same line at the bottom. */}
      <div className="flex flex-1 flex-col gap-1.5 px-4 pt-3.5 pb-4">
        <div className="flex items-start justify-between gap-2">
          <h3 title={p.title} className="line-clamp-2 text-base leading-snug font-bold">
            {/* Stretched link: the whole card opens the place; the photos and the save button sit above it */}
            <Link
              href={href}
              draggable={false}
              className="text-ink outline-none after:absolute after:inset-0 after:rounded-[20px] after:content-[''] hover:text-ink group-hover:text-brand-dark focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset"
            >
              {p.title}
            </Link>
            {p.safety?.verified && <> <VerifiedTick /></>}
          </h3>
          <RatingPill average={p.rating.average} count={p.rating.count} />
        </div>
        <span className="flex min-w-0 items-center gap-1 text-[13px] text-muted-foreground">
          <MapPin aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{areaName(p.locality)}, {p.city}</span>
        </span>
        {roomsNote(p) && <span className="text-[13px] font-bold text-emerald-700">{roomsNote(p)}</span>}
        <span className="text-xs font-semibold text-muted-2">{cardTags(p)}</span>
        <CardSafetyRow safety={p.safety} />
        <span className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <Rent {...rentOf(p)} size="lg" />
          <FreshnessLabel at={p.freshAt} />
        </span>
      </div>
    </div>
  );
}

/** Horizontal card (mobile home "Recently added", brand UI kit). */
export function PropertyRow({ p }: { p: Card }) {
  return (
    <Link
      href={listingPath(p)}
      className="flex gap-4 rounded-[20px] border border-line bg-white p-3 text-ink shadow-[var(--shadow-card)] hover:text-ink"
    >
      <PropertyImage src={p.coverUrl} alt={p.title} seed={p.id} className="size-[108px] shrink-0 rounded-[14px]" iconSize={28} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Tag className="self-start">
          {PROPERTY_TYPE_SHORT[p.type]} · {GENDER_LABEL[p.availableFor]}
        </Tag>
        <span className="flex min-w-0 items-center gap-1 text-base font-bold">
          <span className="truncate">{p.title}</span>
          {p.safety?.verified && <VerifiedTick />}
        </span>
        <span className="text-[13px] text-muted-foreground">
          {p.locality}, {p.city}
          {roomsNote(p) && <> · {roomsNote(p)}</>}
        </span>
        <Rent {...rentOf(p)} />
      </div>
    </Link>
  );
}
