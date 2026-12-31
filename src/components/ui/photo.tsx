"use client";

import Image from "next/image";
import { useState } from "react";
import { canResize } from "@/lib/domain/photos";

/**
 * A listing or property photo, sent at about the size it is shown (WebP, resized by Next's image
 * optimizer) instead of as uploaded, up to 1600 px. `sizes` says how wide it is shown, as in CSS.
 * `className` gives the box: the photo has no size of its own here.
 *
 * A photo the optimizer doesn't take, or fails on (its monthly limit reached, say), is shown as uploaded.
 */
export function Photo({ src, sizes, alt, ...props }: { src: string; sizes: string } & Omit<React.ComponentProps<typeof Image>, "src" | "sizes" | "width" | "height" | "fill" | "unoptimized" | "onError">) {
  const [failed, setFailed] = useState<string | null>(null);
  const asUploaded = failed === src || !canResize(src, process.env.PHOTO_ROOT);
  // The ratio only holds the place where CSS leaves a side open; the class decides the size.
  return <Image {...props} src={src} alt={alt} sizes={sizes} width={1600} height={1200} unoptimized={asUploaded} onError={asUploaded ? undefined : () => setFailed(src)} />;
}
