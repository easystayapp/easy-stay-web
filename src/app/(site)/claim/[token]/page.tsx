import type { Metadata } from "next";
import { ClaimView } from "./claim-view";

// A private link: never indexed, and its address is not passed on to other sites.
export const metadata: Metadata = {
  title: "Take over your listings",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ClaimPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ClaimView token={token} />;
}
