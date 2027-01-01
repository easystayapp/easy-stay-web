"use client";

import { ArrowLeft } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams } from "next/navigation";
import { buildingApi, buildingHref } from "@/components/admin/field/parts";
import { EmptyState, ErrorCallout, ListSkeleton, PageHeader, useAdminGet } from "@/components/admin/ui";
import { PosterDesigner } from "@/components/manage/poster-designer";
import type { FieldBuildingDetail } from "@/types/api";

/** The To-Let board for a property with rooms: its QR code opens the property's page, which lists every room. */
export default function BuildingBoard() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useAdminGet<FieldBuildingDetail>(buildingApi(id), { keepPrevious: false });
  return (
    <>
      <PageHeader title="To-Let board" description="An A4 board for the gate. Its QR code opens this property on easystay.in, with all its rooms." />
      <Link href={buildingHref(id)} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {data?.building.name ?? "Back to the property"}
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this property: {error}</ErrorCallout>}
      {loading && !data?.link ? (
        <ListSkeleton rows={2} />
      ) : (
        data && (data.link ? <PosterDesigner key={data.link.id} l={data.link} lead="To Let" /> : <EmptyState title="No room is online yet">The board’s QR code needs a page seekers can open. Add a room with a free bed first.</EmptyState>)
      )}
    </>
  );
}
