"use client";

import { ArrowLeft } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams } from "next/navigation";
import { listingHref } from "@/components/admin/field/parts";
import { ErrorCallout, ListSkeleton, PageHeader, useAdminGet } from "@/components/admin/ui";
import { PosterDesigner } from "@/components/manage/poster-designer";
import type { FieldListingDetail } from "@/types/api";

/** The To-Let board for a property the team added: an A4 sheet whose QR code opens its page on easystay.in. */
export default function ToLetBoard() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useAdminGet<FieldListingDetail>(`/field/properties/${encodeURIComponent(id)}`, { keepPrevious: false });
  return (
    <>
      <PageHeader title="To-Let board" description="An A4 board for the gate. Its QR code opens this property on easystay.in." />
      <Link href={listingHref(id)} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {data?.listing.title ?? "Back to the property"}
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this property: {error}</ErrorCallout>}
      {loading && !data ? <ListSkeleton rows={2} /> : data && <PosterDesigner key={data.listing.id} l={data.listing} lead="To Let" />}
    </>
  );
}
