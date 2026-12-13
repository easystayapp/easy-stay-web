import type { Metadata } from "next";
import { MyStayView } from "@/components/stay/my-stay-view";

export const metadata: Metadata = {
  title: "My Stay",
  description: "Your room, rent, payments and notices from your owner, once your stay is linked with an invite code.",
  robots: { index: false, follow: false },
};

/** My Stay: the tenant's own place, linked by the owner's invite code. */
export default function MyStayPage() {
  return <MyStayView tab="stay" />;
}
