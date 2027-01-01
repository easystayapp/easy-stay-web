"use client";

import { BedDouble, Building2, Heart, House, IndianRupee, LayoutGrid, Search, User, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { useStay } from "@/components/stay/stay-provider";
import { useAuth } from "@/hooks/use-auth";
import { cx } from "@/lib/client/cx";

/** Screens with their own sticky action bar. */
const HIDE_ON = [/^\/properties\/[^/]+(\/rate)?$/, /^\/inbox\/[^/]+$/];

/**
 * Phone navigation, as in the app (`app.dart`). Someone living in a place gets "Rent" where Saved
 * was (Saved stays in their profile), owners included, and My Stay. Owners and caretakers get
 * Manage, which opens the dashboard, in place of Search; owners not living anywhere also get
 * "My listings". My Stay shows for anyone with a stay, and for seekers who might link one (not
 * caretakers, paused ones included: they can't link a stay as a tenant).
 */
export function BottomNav() {
  const pathname = usePathname();
  const { me } = useAuth();
  const { stay, living, caretaker, caretaking } = useStay();
  if (HIDE_ON.some((re) => re.test(pathname))) return null;
  const owner = !!me?.ownerToolsOn;
  const manages = owner || caretaker;
  const items: { href: string; label: string; icon: LucideIcon; active: boolean; raised?: boolean }[] = [
    { href: "/", label: "Home", icon: House, active: pathname === "/" },
    manages
      ? { href: "/manage", label: "Manage", icon: Building2, active: false }
      : { href: "/search", label: "Search", icon: Search, active: pathname === "/search" || pathname === "/properties" },
    // In the middle of the five, raised in a red circle.
    ...(stay !== null || (!manages && caretaking === "none") ? [{ href: "/my-stay", label: "My Stay", icon: BedDouble, active: pathname === "/my-stay", raised: true }] : []),
    living
      ? { href: "/my-stay/rent", label: "Rent", icon: IndianRupee, active: pathname === "/my-stay/rent" }
      : owner
        ? { href: "/manage/listings", label: "My listings", icon: LayoutGrid, active: false }
        : { href: "/saved", label: "Saved", icon: Heart, active: pathname === "/saved" },
    // An owner's profile is in the Manage dashboard.
    { href: owner ? "/manage/profile" : "/profile", label: "Profile", icon: User, active: pathname.startsWith("/profile") },
  ];
  return (
    <nav
      aria-label="App"
      className={cx(
        "glass-bar fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto grid max-w-md rounded-[24px] border p-1 md:hidden",
        items.length === 5 ? "grid-cols-5" : "grid-cols-4",
      )}
      style={{ viewTransitionName: "site-tabbar" }}
    >
      {items.map(({ href, label, icon: Icon, active, raised }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cx(
            "press flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-[20px] text-sm font-bold whitespace-nowrap transition-colors",
            active ? cx("text-brand-dark hover:text-brand-dark", !raised && "bg-blush") : raised ? "text-ink hover:text-ink" : "text-muted-foreground hover:text-ink",
          )}
        >
          {raised ? (
            // As tall as the other icons, so the names line up; the circle rises out of it.
            <span className="flex h-[22px] items-end">
              <span className={cx("flex size-12 items-center justify-center rounded-full border-4 border-white text-white shadow-[0_8px_16px_-4px_rgb(168_30_51/0.45)] transition-colors", active ? "bg-brand-dark" : "bg-brand")}>
                <Icon aria-hidden className="size-[22px]" strokeWidth={2.2} />
              </span>
            </span>
          ) : (
            <Icon aria-hidden className="size-[22px]" strokeWidth={active ? 2.3 : 1.9} />
          )}
          {label}
        </Link>
      ))}
    </nav>
  );
}
