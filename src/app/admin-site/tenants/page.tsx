import { Suspense } from "react";
import { Stays } from "@/components/admin/team/stays";

export default function Page() {
  // The filters are read from the address, which isn't known while the page is prerendered.
  return (
    <Suspense>
      <Stays status="current" />
    </Suspense>
  );
}
