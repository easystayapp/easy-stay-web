import { PageTransition } from "@/components/ui/page-transition";

/** A template re-mounts on every navigation, so each page transitions in under the header. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}
