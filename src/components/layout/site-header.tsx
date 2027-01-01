"use client";

import { Heart, Plus } from "lucide-react";
import Image from "next/image";
import Link from "@/components/ui/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useSyncExternalStore } from "react";
import { useStay } from "@/components/stay/stay-provider";
import { useAuth } from "@/hooks/use-auth";
import { markMovedInApp } from "@/hooks/use-back";
import { ButtonLink } from "@/components/ui/button";
import { NotificationBell } from "@/components/layout/notification-bell";
import { Avatar, Pill } from "@/components/ui/primitives";
import { cx } from "@/lib/client/cx";

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2 text-ink hover:text-ink max-[399px]:gap-2" aria-label="EasyStay home">
      <Image src="/brand/logo-mark.png" alt="" width={34} height={30} className="h-auto w-[34px] max-[399px]:w-[30px]" priority />
      <span className={cx("text-2xl font-extrabold tracking-tight", compact && "max-sm:sr-only")}>EasyStay</span>
    </Link>
  );
}

const LOGIN_CLASS = "h-11 rounded-xl px-6 max-[399px]:px-4";

/**
 * "Log in", returning to this very page: its filters and search words (the query string) included.
 * Reading the query string needs the Suspense boundary below, or every static page that shows the
 * header would be rendered in the browser only; until it resolves the link returns to the path.
 */
function LoginLink({ pathname }: { pathname: string }) {
  const query = useSearchParams().toString();
  return (
    <ButtonLink href={`/login?next=${encodeURIComponent(query ? `${pathname}?${query}` : pathname)}`} variant="outline" size="sm" className={LOGIN_CLASS}>
      Log in
    </ButtonLink>
  );
}

const navLink = (active: boolean) =>
  cx("text-sm font-semibold hover:text-brand-dark", active ? "text-brand-dark" : "text-ink");

const onScroll = (changed: () => void) => {
  window.addEventListener("scroll", changed, { passive: true });
  return () => window.removeEventListener("scroll", changed);
};

export function SiteHeader() {
  const pathname = usePathname();
  // Clear at the top of a page; frosted once something passes under it.
  const scrolled = useSyncExternalStore(onScroll, () => window.scrollY > 8, () => false);
  const { ready, user, me } = useAuth();
  const ownerOn = !!me?.ownerToolsOn;
  const { stay, living, caretaker, caretaking, loading: stayLoading } = useStay();
  // Looks after a place for its owner (paused too) and isn't an owner: shown as such beside their name.
  const caretakerOnly = !ownerOn && caretaking !== "none";
  // Someone living in a place as a tenant isn't asked to list a property (and not while we don't know yet).
  const offerListing = !ownerOn && !living && !(user && stayLoading);

  // For the pages' back arrows (hooks/use-back): the visitor has moved between pages in this tab.
  const landedOn = useRef(pathname);
  useEffect(() => {
    if (pathname !== landedOn.current) markMovedInApp();
  }, [pathname]);

  return (
    <header className={cx("sticky top-0 z-40 border-b transition-[background-color,border-color,box-shadow] duration-200", scrolled ? "glass-bar" : "border-transparent")} style={{ viewTransitionName: "site-header" }}>
      <div className="container-page flex items-center gap-x-4 gap-y-4 py-4 md:flex-wrap md:gap-x-8">
        <Logo />
        <nav aria-label="Main" className="hidden flex-1 flex-wrap gap-x-6 gap-y-2 md:flex">
          <Link href="/properties" className={navLink(pathname.startsWith("/properties"))}>
            Find a stay
          </Link>
          {ownerOn && (
            <Link href="/manage/listings" className={navLink(false)}>
              My listings
            </Link>
          )}
          {/* Caretakers manage the places they look after there too. */}
          {(ownerOn || caretaker) && (
            <Link href="/manage" className={navLink(false)}>
              Manage properties
            </Link>
          )}
          {/* For tenants; an owner or a caretaker sees it only while they are someone's tenant (a caretaker can't link a stay). */}
          {user && (stay !== null || (!ownerOn && caretaking === "none")) && (
            <Link href="/my-stay" aria-current={pathname === "/my-stay" ? "page" : undefined} className={navLink(pathname === "/my-stay")}>
              My Stay
            </Link>
          )}
          {living && (
            <Link href="/my-stay/rent" aria-current={pathname === "/my-stay/rent" ? "page" : undefined} className={navLink(pathname === "/my-stay/rent")}>
              Rent
            </Link>
          )}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 max-[359px]:gap-1">
          {user && <NotificationBell />}
          <Link
            href="/saved"
            aria-label="Saved properties"
            aria-current={pathname === "/saved" ? "page" : undefined}
            className={cx(
              "hidden h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors hover:text-brand-dark sm:flex md:px-4",
              pathname === "/saved" ? "bg-white/70 text-brand-dark" : "text-ink hover:bg-white/60",
            )}
          >
            <Heart aria-hidden className={cx("size-[18px]", pathname === "/saved" && "fill-current")} />
            <span className="max-md:sr-only">Saved</span>
          </Link>
          {!ready ? (
            <span className="h-11 w-24" />
          ) : user ? (
            <Link href={ownerOn ? "/manage/profile" : "/profile"} aria-label="Profile" className="flex items-center gap-2 text-ink hover:text-ink">
              <span className="relative">
                <Avatar name={me?.displayName || "E"} size={40} />
                {ownerOn && (
                  <span
                    aria-hidden
                    className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-white bg-tag lg:hidden"
                  />
                )}
              </span>
              {me?.displayName && (
                <span className="hidden flex-col items-start gap-1 leading-tight lg:flex">
                  <span className="text-sm font-bold">{me.displayName.split(" ")[0]}</span>
                  {ownerOn && (
                    <Pill>Owner</Pill>
                  )}
                  {caretakerOnly && <Pill>Caretaker</Pill>}
                </span>
              )}
              {ownerOn && <span className="sr-only">Property owner</span>}
              {caretakerOnly && <span className="sr-only">Caretaker</span>}
            </Link>
          ) : (
            <Suspense
              fallback={
                <ButtonLink href={`/login?next=${encodeURIComponent(pathname)}`} variant="outline" size="sm" className={LOGIN_CLASS}>
                  Log in
                </ButtonLink>
              }
            >
              <LoginLink pathname={pathname} />
            </Suspense>
          )}
          {/* Primary call to action: owners already have "My listings" and their own Add property button */}
          {offerListing && (
            <ButtonLink
              href="/owner"
              size="sm"
              aria-label="List property"
              className="ml-1 h-11 gap-2 rounded-xl px-4 font-bold shadow-[0_6px_16px_rgba(214,40,67,0.28)] max-[399px]:ml-0 max-[399px]:px-3 sm:px-6"
            >
              <Plus aria-hidden className="size-[18px] max-[359px]:hidden" strokeWidth={2.5} />
              <span className="max-sm:hidden">List property</span>
              <span aria-hidden className="sm:hidden">List</span>
            </ButtonLink>
          )}
        </div>
      </div>
    </header>
  );
}
