"use client";

import { useEffect, useRef, useState } from "react";
import { Photo } from "@/components/ui/photo";
import { PropertyImage } from "@/components/ui/property-image";
import { cn } from "@/lib/utils";

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** A card in a grid: the whole width on a phone, up to half of it on a tablet, a column of up to about 380 px elsewhere. */
const CARD_SIZES = "(max-width: 667px) 100vw, (max-width: 987px) 50vw, 384px";

/** First slide comes quickly after hover/focus starts, then a steady pace. */
const FIRST_MS = 900;
const SLIDE_MS = 2200;

/**
 * A listing's photos as a carousel that slides on its own while the card is
 * on screen, and can still be swiped (scroll-snap). Pauses on hover and
 * stays still for reduced-motion users. Dots show the
 * position.
 */
export function PhotoSlider({
  photos,
  alt,
  seed,
  className,
  iconSize,
  playing = false,
  priority = false,
  sizes = CARD_SIZES,
}: {
  playing?: boolean;
  /** Above the fold: load the first photo at once. Otherwise every photo waits until its card is near the screen. */
  priority?: boolean;
  /** How wide the photos are shown (see Photo). */
  sizes?: string;
  photos: string[];
  alt: string;
  seed: string;
  className?: string;
  iconSize?: number;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  // The furthest photo reached. Only those and the next one are in the page: a card on screen loads two photos, not all of them.
  const [seen, setSeen] = useState(0);
  const started = useRef(false);
  const reducedMotion = useReducedMotion();
  const total = photos.length;
  const active = playing && !reducedMotion && total > 1;

  // Next photo after a pause, wrapping to the first. A swipe changes `index`,
  // which restarts the wait.
  useEffect(() => {
    if (!active) {
      started.current = false;
      return;
    }
    const t = setTimeout(() => {
      started.current = true;
      const el = track.current;
      if (el) el.scrollTo({ left: ((index + 1) % total) * el.clientWidth });
    }, started.current ? SLIDE_MS : FIRST_MS);
    return () => clearTimeout(t);
  }, [active, index, total]);

  if (total <= 1) return <PropertyImage src={photos[0] ?? null} alt={alt} seed={seed} className={className} iconSize={iconSize} priority={priority} sizes={sizes} />;

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div
        ref={track}
        aria-label={`${alt}: ${total} photos`}
        role="group"
        onScroll={(e) => {
          const el = e.currentTarget;
          const i = Math.round(el.scrollLeft / el.clientWidth);
          if (i !== index) setIndex(i);
          if (i > seen) setSeen(i);
        }}
        className="flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain motion-safe:scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {photos.map((src, k) =>
          k > seen + 1 ? <div key={k} aria-hidden className="size-full shrink-0 snap-start snap-always bg-surface" /> : (
          <Photo
            key={k}
            src={src}
            sizes={sizes}
            alt={k === 0 ? alt : `${alt}, photo ${k + 1}`}
            draggable={false}
            // The box has a fixed size (the card's photo area), so nothing moves when a photo arrives.
            loading={(k === 0 && priority) || playing ? "eager" : "lazy"}
            decoding="async"
            className="size-full shrink-0 snap-start snap-always object-cover"
          />
        ))}
      </div>

      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-ink/35 to-transparent" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-2.5 flex justify-center gap-1.5">
        {photos.map((_, k) => (
          <span
            key={k}
            className={cn(
              "h-1.5 rounded-full shadow-[0_0_2px_rgba(30,27,31,0.3)] transition-[width,background-color] duration-300",
              k === index ? "w-3.5 bg-white" : "w-1.5 bg-white/60",
            )}
          />
        ))}
      </div>
    </div>
  );
}
