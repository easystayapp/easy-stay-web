"use client";

import { ChevronLeft, ChevronRight, XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Photo } from "@/components/ui/photo";
import { cx } from "@/lib/client/cx";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A row of full-width slides that snap: swipe on touch, scroll on a trackpad, `go` for buttons and keys.
 * `index` follows whichever slide is in view.
 */
export function useSnapTrack(n: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  // Where a button or key last sent the track: quick presses count on from there, not from the slide still passing.
  const heading = useRef<number | null>(null);
  const settle = useRef<number | undefined>(undefined);
  const onScroll = () => {
    const el = ref.current;
    if (!el || !el.clientWidth) return;
    const i = Math.min(n - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    setIndex(i);
    if (heading.current === i) heading.current = null;
  };
  const go = (k: number, smooth = true) => {
    const el = ref.current;
    if (!el) return;
    const to = Math.min(n - 1, Math.max(0, k));
    heading.current = to;
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => (heading.current = null), 800); // a swipe can interrupt the scroll
    el.scrollTo({ left: to * el.clientWidth, behavior: smooth && !reducedMotion() ? "smooth" : "instant" });
  };
  const step = (d: number) => go((heading.current ?? index) + d);
  return { ref, index, setIndex, onScroll, go, step };
}

/** Classes for a snapping, scrollbar-free slide track. */
export const SNAP_TRACK = "flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** Every photo of a listing, full screen and uncropped, one at a time. */
export function PhotoViewer({
  photos, title, open, start, onClose,
}: {
  photos: string[]; title: string; open: boolean; start: number; onClose: () => void;
}) {
  const n = photos.length;
  const { ref, index, setIndex, onScroll, go, step } = useSnapTrack(n);
  const rail = useRef<HTMLUListElement>(null);

  // Open on the photo that was tapped (no animation: it should simply be there).
  useEffect(() => {
    if (!open) return;
    setIndex(start);
    const f = requestAnimationFrame(() => go(start, false));
    return () => cancelAnimationFrame(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when opened
  }, [open, start]);

  // Keep the current thumbnail in view.
  useEffect(() => {
    rail.current?.children[index]?.scrollIntoView({ block: "nearest", inline: "center", behavior: reducedMotion() ? "instant" : "smooth" });
  }, [index]);

  const arrow = "absolute top-1/2 hidden size-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/12 text-white backdrop-blur-sm transition-colors hover:bg-white/22 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:flex";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-ink data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") step(1);
            else if (e.key === "ArrowLeft") step(-1);
            else return;
            e.preventDefault();
          }}
          className="fixed inset-0 z-[70] flex flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-white outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <div className="flex items-center gap-4 px-4 pt-4 pb-2 md:px-6 md:pt-6">
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-base font-bold">{title}</DialogPrimitive.Title>
            <span aria-live="polite" className="shrink-0 text-sm font-semibold text-white/70 tabular-nums">
              {index + 1} of {n}
            </span>
            <DialogPrimitive.Close
              aria-label="Close photos"
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/12 transition-colors hover:bg-white/22 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <XIcon aria-hidden className="size-5" />
            </DialogPrimitive.Close>
          </div>

          <div className="relative min-h-0 flex-1">
            <div ref={ref} onScroll={onScroll} className={cx(SNAP_TRACK, "size-full")}>
              {photos.map((src, k) => (
                <div key={src} className="flex size-full shrink-0 snap-center items-center justify-center px-2 py-2 md:px-24">
                  <Photo
                    src={src}
                    sizes="100vw"
                    alt={`${title}, photo ${k + 1} of ${n}`}
                    draggable={false}
                    loading={Math.abs(k - start) <= 1 ? "eager" : "lazy"}
                    decoding="async"
                    className="size-full object-contain select-none"
                  />
                </div>
              ))}
            </div>
            {index > 0 && (
              <button type="button" aria-label="Previous photo" onClick={() => step(-1)} className={cx(arrow, "left-5")}>
                <ChevronLeft aria-hidden className="size-6" />
              </button>
            )}
            {index < n - 1 && (
              <button type="button" aria-label="Next photo" onClick={() => step(1)} className={cx(arrow, "right-5")}>
                <ChevronRight aria-hidden className="size-6" />
              </button>
            )}
          </div>

          {n > 1 && (
            <ul ref={rail} aria-label="Photos" className="mx-auto flex max-w-full gap-2 overflow-x-auto px-4 pt-2 pb-4 [scrollbar-width:none] md:gap-4 md:pb-6">
              {photos.map((src, k) => (
                <li key={src} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => go(k)}
                    aria-label={`Show photo ${k + 1}`}
                    aria-current={k === index}
                    className={cx(
                      "block h-12 w-16 overflow-hidden rounded-lg transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:h-16 md:w-24",
                      k === index ? "opacity-100 ring-2 ring-white ring-offset-2 ring-offset-ink" : "opacity-45 hover:opacity-80",
                    )}
                  >
                    <Photo src={src} sizes="96px" alt="" className="size-full object-cover" loading="lazy" draggable={false} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
