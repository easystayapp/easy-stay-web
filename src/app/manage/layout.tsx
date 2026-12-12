import type { Metadata } from "next";
import { ManageShell } from "@/components/manage/manage-shell";

export const metadata: Metadata = {
  // `absolute` stops the public site's "· EasyStay" suffix from being added.
  title: { absolute: "EasyStay Manage", template: "%s · EasyStay Manage" },
  robots: { index: false, follow: false },
};

export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return <ManageShell>{children}</ManageShell>;
}
