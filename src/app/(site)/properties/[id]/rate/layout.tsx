import type { Metadata } from "next";

/** The rating form is for a signed-in person: nothing here for a search engine (the page itself is a client component, so the rule lives here). */
export const metadata: Metadata = {
  title: "Rate this property",
  robots: { index: false, follow: false },
};

export default function RateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
