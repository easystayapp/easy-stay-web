"use client";

/* eslint-disable @next/next/no-img-element -- uploaded photos */
import { Camera, RotateCw, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { Spinner } from "@/components/ui/spinner";
import { api, errorMessage } from "@/lib/client/api";
import { MAX_PHOTOS, MIN_PHOTOS } from "@/lib/domain/catalog";
import { shrinkImage } from "@/lib/client/shrink-image";
import type { Photo } from "@/lib/domain/types";

/** A chosen file on its way up: waiting its turn, uploading, or failed (kept, with a retry). */
interface Pending {
  id: number;
  file: File;
  /** The file itself, shown in its tile while it uploads. */
  preview: string;
  status: "queued" | "uploading" | "failed";
}

/** A 40px target around a small round control, so it is easy to hit on a phone. */
const CORNER = "absolute flex size-10 items-center justify-center";
const CHIP = "flex size-7 items-center justify-center rounded-full bg-white/90 text-ink";

/** 3–5 listing photos. First photo is the cover; tap ★ to make another the cover. */
export function PhotoUploader({
  photos,
  onChange,
  invalid,
  upload = api.uploadPhoto,
}: {
  photos: Photo[];
  onChange: (p: Photo[]) => void;
  invalid?: boolean;
  /** Where a chosen file goes. The owner's own upload by default; the admin console passes its own. */
  upload?: (file: File) => Promise<Photo>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  // The files still going up, in the order chosen. The ref is the truth (the upload loop reads it); the state draws it.
  const queue = useRef<Pending[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const running = useRef(false);
  const nextId = useRef(0);
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  // Previews are object URLs: let go of them when the form goes away.
  useEffect(() => () => queue.current.forEach((x) => URL.revokeObjectURL(x.preview)), []);

  const draw = () => setPending([...queue.current]);
  const patch = (id: number, status: Pending["status"]) => {
    queue.current = queue.current.map((x) => (x.id === id ? { ...x, status } : x));
    draw();
  };
  const drop = (id: number) => {
    const gone = queue.current.find((x) => x.id === id);
    if (gone) URL.revokeObjectURL(gone.preview);
    queue.current = queue.current.filter((x) => x.id !== id);
    draw();
  };

  /** One file at a time, in the order chosen (the first photo is the cover). A failure stays on its tile; the rest go on. */
  const pump = async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let next = queue.current.find((x) => x.status === "queued"); next; next = queue.current.find((x) => x.status === "queued")) {
        const { id, file } = next;
        patch(id, "uploading");
        try {
          // Scaled down first (a phone photo is several MB; a listing shows 1600 px at most).
          const uploaded = await upload(await shrinkImage(file));
          // Removed while it was uploading: leave it out.
          if (!queue.current.some((x) => x.id === id)) continue;
          latest.current = [...latest.current, uploaded];
          onChange(latest.current);
          drop(id);
        } catch (e) {
          patch(id, "failed");
          toast(errorMessage(e), "error");
        }
      }
    } finally {
      running.current = false;
    }
  };

  const add = (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_PHOTOS - latest.current.length - queue.current.length;
    const batch = [...files].slice(0, Math.max(0, room));
    if (files.length > batch.length) toast(`You can add up to ${MAX_PHOTOS} photos.`, "error");
    queue.current = [...queue.current, ...batch.map((file) => ({ id: nextId.current++, file, preview: URL.createObjectURL(file), status: "queued" as const }))];
    draw();
    if (input.current) input.current.value = "";
    void pump();
  };
  const retry = (id: number) => {
    patch(id, "queued");
    void pump();
  };

  const tiles = photos.length + pending.length;
  return (
    <div className="flex flex-col gap-2">
      {/* Three across on a phone: the tiles are then wide enough for two 40px controls that don't touch. */}
      <div className="grid max-w-xl grid-cols-3 gap-2 sm:grid-cols-5">
        {photos.map((p, i) => (
          <div key={p.path} className="group relative aspect-square overflow-hidden rounded-xl bg-surface">
            <img src={p.url} alt={`Photo ${i + 1}`} loading="lazy" decoding="async" className="size-full object-cover" />
            {i === 0 ? (
              <span className="absolute bottom-1 left-1 rounded-md bg-ink/75 px-1.5 py-0.5 text-[10px] font-bold text-white">Cover</span>
            ) : (
              <button
                type="button"
                aria-label={`Make photo ${i + 1} the cover`}
                onClick={() => onChange([p, ...photos.filter((x) => x.path !== p.path)])}
                className={`${CORNER} bottom-0 left-0`}
              >
                <span className={CHIP}>
                  <Star aria-hidden className="size-3.5" />
                </span>
              </button>
            )}
            <button
              type="button"
              aria-label={`Remove photo ${i + 1}`}
              onClick={() => onChange(photos.filter((x) => x.path !== p.path))}
              className={`${CORNER} top-0 right-0`}
            >
              <span className={CHIP}>
                <X aria-hidden className="size-3.5" />
              </span>
            </button>
          </div>
        ))}
        {/* Each file still going up has its own tile: its picture, and whether it is waiting, uploading or failed. */}
        {pending.map((u, i) => {
          const n = photos.length + i + 1;
          return (
            <div key={`u${u.id}`} className="relative aspect-square overflow-hidden rounded-xl bg-blush text-brand">
              <img src={u.preview} alt="" decoding="async" className={`size-full object-cover ${u.status === "failed" ? "opacity-30" : "opacity-50"}`} />
              {u.status === "failed" ? (
                <button
                  type="button"
                  onClick={() => retry(u.id)}
                  aria-label={`Photo ${n} didn't upload. Try again`}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[11px] font-extrabold text-destructive"
                >
                  <RotateCw aria-hidden className="size-5" />
                  Retry
                </button>
              ) : (
                <span role="status" className="absolute inset-0 flex items-center justify-center">
                  {u.status === "uploading" ? (
                    <Spinner className="size-5" aria-label={`Uploading photo ${n}`} />
                  ) : (
                    <span className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-ink">Waiting</span>
                  )}
                </span>
              )}
              {u.status !== "uploading" && (
                <button type="button" aria-label={u.status === "failed" ? `Remove photo ${n}, which didn't upload` : `Don't upload photo ${n}`} onClick={() => drop(u.id)} className={`${CORNER} top-0 right-0`}>
                  <span className={CHIP}>
                    <X aria-hidden className="size-3.5" />
                  </span>
                </button>
              )}
            </div>
          );
        })}
        {tiles < MAX_PHOTOS && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            aria-label="Add photos"
            data-invalid={invalid || undefined}
            className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] border-dashed bg-white text-[11px] font-bold text-brand hover:bg-blush ${invalid ? "border-destructive" : "border-brand"}`}
          >
            <Camera aria-hidden className="size-[22px]" />
            Add
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
      {pending.some((u) => u.status === "failed") && (
        <span role="alert" className="text-xs font-semibold text-destructive">
          Some photos didn&apos;t upload. Tap Retry on a photo, or remove it.
        </span>
      )}
      <span className="text-xs font-semibold text-muted-foreground">
        {photos.length} of {MAX_PHOTOS} · add {MIN_PHOTOS}–{MAX_PHOTOS} · JPG, PNG or WebP under 5 MB
      </span>
    </div>
  );
}
