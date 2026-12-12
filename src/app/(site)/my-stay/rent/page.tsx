import type { Metadata } from "next";
import { MyStayView } from "@/components/stay/my-stay-view";

export const metadata: Metadata = {
  title: "Rent",
  description: "Pay your rent by UPI, tell your owner you paid, and see every month’s status.",
  robots: { index: false, follow: false },
};

/** The tenant's Rent tab: what to pay next and every month so far. */
export default function MyStayRentPage() {
  return <MyStayView tab="rent" />;
}
