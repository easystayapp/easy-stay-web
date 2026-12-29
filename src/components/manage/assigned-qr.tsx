"use client";

import { QrCode } from "lucide-react";
import { useCallback } from "react";
import { useLoaded } from "@/components/manage/account";
import { BannerMaker, type BannerSubject } from "@/components/manage/banner-maker";
import { api } from "@/lib/client/api";
import type { QrTarget } from "@/types/api";

/** The QR code EasyStay assigned to a property, on a banner to fill in and download (`banner`: what it says at first). Owners see it here; only the EasyStay team makes and assigns codes. */
export function AssignedQr({ kind, id, banner }: QrTarget & { banner: BannerSubject }) {
  const { data, error, reload } = useLoaded(useCallback(() => api.assignedQr({ kind, id }), [kind, id]));
  if (error && !data) {
    return (
      <p role="alert" className="py-6 text-center text-sm font-semibold text-brand-dark">
        Couldn’t load the QR code: {error}{" "}
        <button type="button" className="underline" onClick={() => void reload()}>Try again</button>
      </p>
    );
  }
  if (!data) return <div aria-busy className="aspect-[2/1] w-full animate-pulse rounded-2xl bg-surface-2" />;
  if (!data.qr) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <QrCode className="size-10 text-muted-2" aria-hidden />
        <p className="font-bold">No QR code assigned yet</p>
        <p className="max-w-[45ch] text-sm text-muted-2">It shows here once the EasyStay team assigns one to this property.</p>
      </div>
    );
  }
  return <BannerMaker about={banner} url={data.qr.url} />;
}
