"use client";

import { CaretakingPanel } from "@/components/manage/caretaking";
import { Screen } from "@/components/manage/ui";

export default function Caretaking() {
  return (
    <Screen title="Caretaker invites" description="Places other owners asked you to look after: their rooms, tenants, rent, complaints and notices.">
      {() => <CaretakingPanel />}
    </Screen>
  );
}
