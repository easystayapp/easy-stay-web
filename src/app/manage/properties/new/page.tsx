"use client";

import { BuildingForm } from "@/components/manage/building-form";
import { Screen } from "@/components/manage/ui";

export default function NewProperty() {
  return (
    <Screen title="Add a property" description="The PG or building. Its rooms and tenants come next.">
      {() => (
        <div className="mx-auto max-w-3xl">
          <BuildingForm existing={null} />
        </div>
      )}
    </Screen>
  );
}
