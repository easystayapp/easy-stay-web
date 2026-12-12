"use client";

import { BuildingForm } from "@/components/manage/building-form";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { ButtonLink } from "@/components/ui/button";
import { Screen } from "@/components/manage/ui";

export default function NewProperty() {
  const { isOwner } = useManage();
  return (
    <Screen title="Add a property" description="The PG or building. Its rooms and tenants come next.">
      {() => !isOwner ? (
        <OwnerOnly title="Properties are added by their owner">
          You look after places for their owners. To add one of your own, become a verified owner first.
          <span className="mt-5 flex justify-center"><ButtonLink href="/owner/setup" size="sm" variant="neutral">Become an owner</ButtonLink></span>
        </OwnerOnly>
      ) : (
        <div className="mx-auto max-w-3xl">
          <BuildingForm existing={null} />
        </div>
      )}
    </Screen>
  );
}
