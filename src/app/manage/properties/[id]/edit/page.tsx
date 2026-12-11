"use client";

import { useParams } from "next/navigation";
import { EmptyState } from "@/components/admin/ui";
import { BuildingForm } from "@/components/manage/building-form";
import { Screen } from "@/components/manage/ui";
import { findBuilding } from "@/lib/manage/views";

export default function EditProperty() {
  const { id } = useParams<{ id: string }>();
  return (
    <Screen title="Edit property" description="Changes reach the listings of all its rooms.">
      {(d) => {
        const b = findBuilding(d, id);
        return b ? (
          <div className="mx-auto max-w-3xl">
            <BuildingForm existing={b.building} />
          </div>
        ) : (
          <EmptyState title="Property not found">It may have been removed on another device.</EmptyState>
        );
      }}
    </Screen>
  );
}
