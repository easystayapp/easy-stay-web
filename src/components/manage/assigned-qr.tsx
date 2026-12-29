"use client";

import { Megaphone, QrCode } from "lucide-react";
import { useCallback, useId, useState } from "react";
import { useLoaded } from "@/components/manage/account";
import { BannerDialog, type BannerSubject } from "@/components/manage/banner-dialog";
import { qr } from "@/components/manage/poster-art";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";
import type { QrTarget } from "@/types/api";

/** Clear space around the code, in the same units as its size: scanners need it. */
const QUIET = 10;
const SIZE = 100;

/** The QR code EasyStay assigned to a property, large and centred, with a banner to make from it (`banner`: what it says). Owners see it here; only the EasyStay team makes and assigns codes. */
export function AssignedQr({ kind, id, banner }: QrTarget & { banner: BannerSubject }) {
  const [making, setMaking] = useState(false);
  const { data, error, reload } = useLoaded(useCallback(() => api.assignedQr({ kind, id }), [kind, id]));
  const title = useId();
  if (error && !data) {
    return (
      <p role="alert" className="py-6 text-center text-sm font-semibold text-brand-dark">
        Couldn’t load the QR code: {error}{" "}
        <button type="button" className="underline" onClick={() => void reload()}>Try again</button>
      </p>
    );
  }
  if (!data) return <div aria-busy className="mx-auto aspect-square w-full max-w-80 animate-pulse rounded-2xl bg-surface-2" />;
  if (!data.qr) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <QrCode className="size-10 text-muted-2" aria-hidden />
        <p className="font-bold">No QR code assigned yet</p>
        <p className="max-w-[45ch] text-sm text-muted-2">It shows here once the EasyStay team assigns one to this property.</p>
      </div>
    );
  }
  const { url } = data.qr;
  const box = SIZE + 2 * QUIET;
  return (
    <figure className="mx-auto w-full max-w-80 text-center">
      <svg
        viewBox={`0 0 ${box} ${box}`}
        role="img"
        aria-labelledby={title}
        className="block h-auto w-full rounded-2xl bg-white ring-1 ring-ink/10"
        // Drawn from the server's own link only.
        dangerouslySetInnerHTML={{ __html: `<title id="${title}">QR code that opens this property</title>${qr(url, QUIET, QUIET, SIZE, "Q")}` }}
      />
      <figcaption className="mt-2 font-mono text-xs break-all text-muted-2">{url.replace(/^https?:\/\//, "")}</figcaption>
      <Button variant="neutral" size="sm" className="mt-3" onClick={() => setMaking(true)}>
        <Megaphone aria-hidden /> Create a banner
      </Button>
      {making && <BannerDialog about={banner} url={url} onClose={() => setMaking(false)} />}
    </figure>
  );
}
