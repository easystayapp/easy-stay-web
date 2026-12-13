"use client";

import { useParams } from "next/navigation";
import { EmptyState } from "@/components/admin/ui";
import { BuildingForm } from "@/components/manage/building-form";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { Screen } from "@/components/manage/ui";
import { findBuilding } from "@/lib/manage/views";

export default function EditProperty() {
  const { id } = useParams<{ id: string }>();
  const { owns } = useManage();
  return (
    <Screen title="Edit property" description="Changes reach the listings of all its rooms.">
      {(d) => {
        const b = findBuilding(d, id);
        return b && !owns(b.building) ? (
          <OwnerOnly>{b.building.ownerName || "The owner"} edits this property’s details and photos. You can change its rooms, house info and food menu.</OwnerOnly>
        ) : b ? (
          <BuildingForm existing={b.building} />
        ) : (
          <EmptyState title="Property not found">It may have been removed on another device.</EmptyState>
        );
      }}
    </Screen>
  );
}
