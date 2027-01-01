"use client";

import { BedDouble, Heart, MapPin, Snowflake, Sofa, Sparkles, SquareParking, UserRound, Utensils, Wifi, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { useHoverPopover } from "@/hooks/use-hover-popover";
import { useSaved } from "@/hooks/use-saved";
import { PhotoSlider } from "@/components/property/photo-slider";
import { ContactButtons } from "@/components/property/contact-buttons";
import { CardSafetyRow, VerifiedTick } from "@/components/property/safety-badges";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PropertyImage } from "@/components/ui/property-image";
import { RatingPill, Tag } from "@/components/ui/primitives";
import { cx } from "@/lib/client/cx";
import { areaName } from "@/lib/domain/landing";
import { AMENITY_LABEL, FURNISHING_LABEL, GENDER_LABEL, PROPERTY_TYPE_SHORT, SHARING_LABEL } from "@/lib/domain/catalog";
import type { PropertyCard as Card } from "@/types/api";
import { availabilityLabel, formatRupees } from "@/lib/domain/format";
import { listingPath } from "@/lib/domain/slug";

type Fact = { icon: LucideIcon; label: string };

/** Facts a card has room for; the rest are counted ("+2 more") and shown in a popover. */
const MAX_FACTS = 4;

/** What decides a stay at a glance, most deciding first: what it is, who it is for, then what comes with it. */
function cardFacts(p: Card): Fact[] {
  // A card for several rooms can't name one sharing: the rooms may differ.
  const kind = p.rooms && p.rooms.count > 1 ? PROPERTY_TYPE_SHORT[p.type] : `${PROPERTY_TYPE_SHORT[p.type]} · ${SHARING_LABEL[p.sharing]}`;
  const has = (a: Card["amenities"][number]) => p.amenities.includes(a);
  return [
    { icon: BedDouble, label: kind },
    { icon: UserRound, label: GENDER_LABEL[p.availableFor] },
    ...(p.food ? [{ icon: Utensils, label: "Food" }] : []),
    ...(has("wifi") ? [{ icon: Wifi, label: AMENITY_LABEL.wifi }] : []),
    ...(has("ac") ? [{ icon: Snowflake, label: AMENITY_LABEL.ac }] : []),
    ...(p.furnishing ? [{ icon: Sofa, label: FURNISHING_LABEL[p.furnishing] }] : []),
    ...(has("parking") ? [{ icon: SquareParking, label: AMENITY_LABEL.parking }] : []),
  ];
}

const CHIP = "inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1.5 text-sm leading-none font-semibold whitespace-nowrap text-muted-2";

function FactChip({ icon: Icon, label }: Fact) {
  return (
    <li className={CHIP}>
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      {label}
    </li>
  );
}

function CardFacts({ p }: { p: Card }) {
  const facts = cardFacts(p);
  const rest = facts.slice(MAX_FACTS);
  return (
    <ul className="flex flex-wrap gap-1.5">
      {facts.slice(0, MAX_FACTS).map((f) => <FactChip key={f.label} {...f} />)}
      {rest.length > 0 && (
        <li className="inline-flex">
          <MoreFacts facts={rest} />
        </li>
      )}
    </ul>
  );
}

/** "+2 more": the facts a card has no room for, on hover with a mouse and on tap or Enter otherwise. */
function MoreFacts({ facts }: { facts: Fact[] }) {
  const more = useHoverPopover();
  return (
    <Popover {...more.root}>
      <PopoverTrigger
        type="button"
        aria-label={`+${facts.length} more: ${facts.map((f) => f.label).join(", ")}`}
        {...more.trigger}
        // Above the card's stretched link, with a taller area to tap than the chip itself.
        className={cx(
          CHIP,
          "relative z-10 cursor-pointer transition-colors duration-200 before:absolute before:-inset-x-1 before:-inset-y-2 before:content-[''] hover:bg-blush hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand data-[state=open]:bg-blush data-[state=open]:text-brand-dark",
        )}
      >
        +{facts.length} more
      </PopoverTrigger>
      <PopoverContent side="bottom" sideOffset={6} collisionPadding={12} {...more.content} className="w-auto max-w-[260px] motion-reduce:zoom-in-100 motion-reduce:slide-in-from-bottom-0 motion-reduce:slide-in-from-top-0">
        <ul className="flex flex-wrap gap-1.5">
          {facts.map((f) => <FactChip key={f.label} {...f} />)}
        </ul>
      </PopoverContent>
    </Popover>
  );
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

function Rent({ rent, from = false }: { rent: number; from?: boolean }) {
  return (
    <span className="text-base font-extrabold text-brand">
      {from && <span className="text-sm font-semibold text-muted-foreground">From </span>}
      {formatRupees(rent)}
      <span className="text-sm font-semibold text-muted-foreground">/month</span>
    </span>
  );
}

/** The rent at the foot of a card, under a word saying whether it is the rent or the lowest of several. */
function CardRent({ rent, from }: { rent: number; from: boolean }) {
  return (
    <span className="flex flex-col whitespace-nowrap">
      <span className="text-sm font-medium text-muted-foreground">{from ? "Starts from" : "Rent"}</span>
      <span className="text-base leading-6 font-extrabold tracking-tight text-ink @[340px]:text-2xl">
        {formatRupees(rent)}
        <span className="text-sm font-semibold tracking-normal text-muted-foreground">/mo</span>
      </span>
    </span>
  );
}

/** The title and its green tick, the tick held to the last word so it never wraps to a line of its own. */
function TickedTitle({ title }: { title: string }) {
  const words = title.trim().split(/\s+/);
  const last = words.pop();
  return (
    <>
      {words.join(" ")}{" "}
      <span className="whitespace-nowrap">
        {last} <VerifiedTick />
      </span>
    </>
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
        <Link href={href} tabIndex={-1} aria-hidden="true" draggable={false} className="relative z-10 block size-full">
          <PhotoSlider photos={p.photos} alt={p.title} seed={p.id} className="size-full" playing={hovered || focused} priority={priority} />
        </Link>
        {/* Info, not an action: flat translucent label with a status dot */}
        <span className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
          {p.featured && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white py-1 pr-2.5 pl-2 text-sm leading-none font-bold text-brand-dark shadow-sm">
              <Sparkles aria-hidden className="size-3" />
              Featured
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink/75 py-1 pr-2.5 pl-2 text-sm leading-none font-semibold text-white backdrop-blur-sm">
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
      <div className="flex flex-1 flex-col gap-2 px-4 pt-3.5 pb-4">
        <div className="flex items-start justify-between gap-2">
          <h3 title={p.title} className="line-clamp-2 text-base leading-snug font-bold">
            {/* Stretched link: the whole card opens the place; the photos and the save button sit above it */}
            <Link
              href={href}
              draggable={false}
              className="text-ink outline-none after:absolute after:inset-0 after:rounded-[20px] after:content-[''] hover:text-ink group-hover:text-brand-dark focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset"
            >
              {p.safety?.verified ? <TickedTitle title={p.title} /> : p.title}
            </Link>
          </h3>
          <RatingPill average={p.rating.average} count={p.rating.count} withCount className="mt-0.5" />
        </div>
        <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
          <MapPin aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{areaName(p.locality)}, {p.city}</span>
        </span>
        {roomsNote(p) && <span className="self-start rounded-full bg-emerald-50 px-2.5 py-1.5 text-sm leading-none font-bold text-emerald-700">{roomsNote(p)}</span>}
        <CardFacts p={p} />
        <CardSafetyRow safety={p.safety} />
        <div className="@container mt-auto border-t border-line pt-3.5">
          <div className="flex flex-wrap items-end justify-between gap-x-2 gap-y-3">
            <CardRent {...rentOf(p)} />
            {/* An answer cached before cards carried the channels has none. */}
            <ContactButtons id={p.id} title={p.title} channels={p.contactChannels ?? []} />
          </div>
        </div>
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
        <span className="text-sm text-muted-foreground">
          {p.locality}, {p.city}
          {roomsNote(p) && <> · {roomsNote(p)}</>}
        </span>
        <Rent {...rentOf(p)} />
      </div>
    </Link>
  );
}
