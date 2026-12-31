"use client";

import { Images } from "lucide-react";
import { useState } from "react";
import { Photo } from "@/components/ui/photo";
import { PropertyImage } from "@/components/ui/property-image";
import { cx } from "@/lib/client/cx";
import { PhotoViewer, SNAP_TRACK, useSnapTrack } from "./photo-viewer";

/** Two thirds of the page beside the smaller photos; the whole width on a phone. */
const COVER_SIZES = "(max-width: 767px) 100vw, 820px";
/** The strip on a phone, and the smaller photos of the mosaic. */
const PHOTO_SIZES = "(max-width: 767px) 100vw, 410px";

/**
 * The cover: the page's largest picture, so it is asked for first. The phone strip and the desktop
 * mosaic both show it (one is hidden by CSS); it is the same address, so it is fetched once.
 */
function CoverImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <Photo src={src} sizes={COVER_SIZES} alt={alt} loading="eager" fetchPriority="high" decoding="async" className={cx("object-cover", className)} />;
}

/** One clickable photo in the desktop mosaic. */
function MosaicCell({
  photos, k, n, title, seed, onOpen, className, iconSize, children,
}: {
  photos: string[]; k: number; n: number; title: string; seed: string; onOpen: (k: number) => void;
  className?: string; iconSize?: number; children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(k)}
      aria-label={k === 0 ? "Open photo gallery" : `Open photo ${k + 1} of ${n}`}
      className={cx("group relative block min-h-0 overflow-hidden outline-offset-[-3px] focus-visible:outline-3 focus-visible:outline-brand", className)}
    >
      {k === 0 && photos[0] ? (
        <CoverImage src={photos[0]} alt={`${title} — cover photo`} className="size-full transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none" />
      ) : (
        <PropertyImage
          src={photos[k]}
          alt={k === 0 ? `${title} — cover photo` : `${title} — photo ${k + 1}`}
          seed={k === 0 ? seed : `${seed}${k + 1}`}
          className="size-full transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transition-none"
          iconSize={iconSize}
          sizes={PHOTO_SIZES}
        />
      )}
      {children}
    </button>
  );
}

/** Listing photos: a swipeable strip on phones, a mosaic on desktop; any photo opens the full-screen viewer. */
export function Gallery({ photos, title, seed, overlay }: { photos: string[]; title: string; seed: string; overlay?: React.ReactNode }) {
  const [all, setAll] = useState(false);
  const [from, setFrom] = useState(0);
  const n = photos.length;
  const { ref: stripRef, index: shown, onScroll: onStripScroll } = useSnapTrack(n);
  const openAt = (k: number) => {
    setFrom(k);
    setAll(true);
  };
  // Three at a glance: the cover, and up to two photos stacked beside it.
  const tiles = Math.max(0, Math.min(n - 1, 2));
  const cell = { photos, n, title, seed, onOpen: openAt };

  return (
    <>
      {/* Phones: swipe through the photos, tap one to see it full screen */}
      <div className="relative -mx-4 h-[280px] sm:-mx-6 md:hidden">
        {n === 0 ? (
          <PropertyImage src={null} alt={title} seed={seed} className="size-full" iconSize={46} />
        ) : (
          <div ref={stripRef} onScroll={onStripScroll} className={cx(SNAP_TRACK, "size-full")}>
            {photos.map((src, k) => (
              <button
                key={src}
                type="button"
                onClick={() => openAt(k)}
                aria-label={`Open photo ${k + 1} of ${n} full screen`}
                className="size-full shrink-0 snap-center outline-offset-[-3px] focus-visible:outline-3 focus-visible:outline-brand"
              >
                {k === 0 ? (
                  <CoverImage src={src} alt={`${title}, photo 1`} className="size-full" />
                ) : (
                  <PropertyImage src={src} alt={`${title}, photo ${k + 1}`} seed={seed} className="size-full" sizes={PHOTO_SIZES} />
                )}
              </button>
            ))}
          </div>
        )}
        {overlay}
        {n > 1 && (
          <span aria-hidden className="pointer-events-none absolute right-4 bottom-4 flex items-center gap-1.5 rounded-full bg-ink/75 px-3 py-1 text-xs font-bold text-white tabular-nums">
            <Images className="size-3.5" />
            {shown + 1} / {n}
          </span>
        )}
      </div>

      {/* Desktop: big cover + two stacked photos; the lower one says how many more there are */}
      <div
        className={cx(
          "relative hidden h-[440px] gap-3 overflow-hidden rounded-[24px] md:grid",
          tiles >= 1 ? "grid-cols-[2fr_1fr] grid-rows-2" : "grid-cols-1",
        )}
      >
        <MosaicCell {...cell} k={0} className={tiles >= 1 ? "row-span-2" : ""} iconSize={56} />
        {Array.from({ length: tiles }, (_, t) => {
          const k = t + 1;
          const last = t === tiles - 1;
          // A single photo beside the cover takes the full height.
          const span = tiles === 1 ? "row-span-2" : "";
          const hidden = n - (tiles + 1);
          return (
            <MosaicCell key={k} {...cell} k={k} className={span}>
              {last && hidden > 0 && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-ink/55 text-white transition-colors group-hover:bg-ink/65">
                  <Images aria-hidden className="size-6" />
                  <span className="text-[17px] font-extrabold">+{hidden} more</span>
                  <span className="text-sm font-semibold text-white/85">View all {n} photos</span>
                </span>
              )}
            </MosaicCell>
          );
        })}
        {n > 1 && n <= tiles + 1 && (
          <button
            type="button"
            onClick={() => openAt(0)}
            className="absolute right-4 bottom-4 flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13px] font-bold text-ink shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Images aria-hidden className="size-4" />
            View all {n} photos
          </button>
        )}
      </div>

      {n > 0 && <PhotoViewer photos={photos} title={title} open={all} start={from} onClose={() => setAll(false)} />}
    </>
  );
}
