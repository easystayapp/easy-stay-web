"use client";

import { ArrowLeft } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { buildingApi, buildingBackend, buildingHref } from "@/components/admin/field/parts";
import { ErrorCallout, ListSkeleton, PageHeader, useAdminGet } from "@/components/admin/ui";
import { ListingForm } from "@/components/manage/listing-form";
import type { FieldBuildingDetail } from "@/types/api";

/** Changes what all the rooms of a property share: name, place, photos, what's included. */
export default function EditBuilding() {
  const { id } = useParams<{ id: string }>();
  // `fresh`: the form copies the details into its own state once, so it starts only from an answer
  // asked for after this page opened, never from one kept from before the last save.
  const { data, error, loading, reload } = useAdminGet<FieldBuildingDetail>(buildingApi(id), { fresh: true });
  const owner = data?.owner;
  const kind = data?.building.kind;
  const backend = useMemo(() => (owner && kind ? { ...buildingBackend(owner, kind), listHref: buildingHref(id) } : null), [owner, kind, id]);
  return (
    <>
      <PageHeader title="Edit property details" description="The name, place, photos and what’s included. Every room’s page shows them." />
      <Link href={buildingHref(id)} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {data?.building.name ?? "Back to the property"}
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this property: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && owner && backend && (data.building.handedOver ? (
          <ErrorCallout>This property is in {owner.name}’s own account now. They change it from Manage.</ErrorCallout>
        ) : (
          <ListingForm key={id} existing={null} contactPhone={owner.phone} backend={backend} shared={{ id, input: data.input, type: kind === "PG" ? "pg" : "flat", saveLabel: "Save changes" }} />
        ))
      )}
    </>
  );
}
