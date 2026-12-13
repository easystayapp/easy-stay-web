import { PageTransition } from "@/components/ui/page-transition";

/** Re-mounts on every dashboard navigation: the page swaps inside the sidebar and top bar, which hold still. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <PageTransition focus>{children}</PageTransition>;
}
