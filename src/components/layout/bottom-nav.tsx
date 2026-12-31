"use client";

import { Building2, Heart, House, IndianRupee, KeyRound, LayoutGrid, Search, User } from "lucide-react";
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
  const items = [
    { href: "/", label: "Home", icon: House, active: pathname === "/" },
    manages
      ? { href: "/manage", label: "Manage", icon: Building2, active: false }
      : { href: "/search", label: "Search", icon: Search, active: pathname === "/search" || pathname === "/properties" },
    living
      ? { href: "/my-stay/rent", label: "Rent", icon: IndianRupee, active: pathname === "/my-stay/rent" }
      : owner
        ? { href: "/manage/listings", label: "My listings", icon: LayoutGrid, active: false }
        : { href: "/saved", label: "Saved", icon: Heart, active: pathname === "/saved" },
    ...(stay !== null || (!manages && caretaking === "none") ? [{ href: "/my-stay", label: "My Stay", icon: KeyRound, active: pathname === "/my-stay" }] : []),
    // An owner's profile is in the Manage dashboard.
    { href: owner ? "/manage/profile" : "/profile", label: "Profile", icon: User, active: pathname.startsWith("/profile") },
  ];
  return (
    <nav
      aria-label="App"
      className={cx(
        "fixed inset-x-0 bottom-0 z-40 grid h-[76px] items-center border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden",
        items.length === 5 ? "grid-cols-5" : "grid-cols-4",
      )}
      style={{ viewTransitionName: "site-tabbar" }}
    >
      {items.map(({ href, label, icon: Icon, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cx(
            "press flex flex-col items-center gap-1 text-[11px] font-bold",
            active ? "text-brand hover:text-brand" : "text-muted-foreground hover:text-ink",
          )}
        >
          <Icon aria-hidden className="size-[22px]" strokeWidth={active ? 2.3 : 1.9} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
