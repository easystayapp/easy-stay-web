"use client";

import { type User, onIdTokenChanged, signOut } from "firebase/auth";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import Image from "next/image";
import Link from "@/components/ui/link";
import { usePathname, useRouter } from "next/navigation";
import { AlertDialog, Dialog as DialogPrimitive } from "radix-ui";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageSpinner } from "@/components/ui/page-spinner";
import { ADMIN_SESSION_EXPIRED, AdminApiError, adminFetch } from "@/lib/client/admin-api";
import { firebaseAuth, firebaseConfigured } from "@/lib/client/firebase";
import { type BarTitle, BarTitleCtx } from "./shell/bar-title";
import { CommandPalette, ShortcutHint, useCommandShortcut } from "./shell/command-palette";
import { SECTIONS, isActive, safeNext } from "./shell/nav";
import { CountBadge, QueueCountsProvider, useQueueBadges } from "./shell/queue-counts";

type Admin = { uid: string; email: string | null; name: string | null; superAdmin?: boolean };
const AdminCtx = createContext<Admin | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;
/**
 * Whether the signed-in admin is a super admin, as the API said at sign-in. It only decides what
 * the console offers: the API checks again on every super-admin action.
 */
export const useSuperAdmin = () => useContext(AdminCtx)?.superAdmin === true;

export { useBarTitle } from "./shell/bar-title";


const COLLAPSED_KEY = "easystay-admin:sidebar-collapsed";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

/** Redirects to /login unless the signed-in user is confirmed as an admin by the API. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  // "unreachable": signed in, but the first access check never got an answer (no connection).
  const [state, setState] = useState<"loading" | "anon" | "ok" | "unreachable">(firebaseConfigured() ? "loading" : "anon");
  const [admin, setAdmin] = useState<Admin | null>(null);
  /** The API refused the sign-in part-way through (a 401 on any call): ask before leaving the page. */
  const [expired, setExpired] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const onLogin = path === "/login";

  const check = useCallback(async (u: User) => {
    try {
      const me = await adminFetch<Admin>("/me");
      if (firebaseAuth().currentUser?.uid !== u.uid) return; // signed out while it was asked
      setAdmin(me);
      setState("ok");
    } catch (e) {
      if (firebaseAuth().currentUser?.uid !== u.uid) return; // signed out meanwhile: that already set the state
      if (e instanceof AdminApiError && (e.status === 401 || e.status === 403)) {
        await signOut(firebaseAuth()); // signed in but not an admin (or session too old)
        setState("anon");
      } else {
        // No answer (a network blip while the hourly token refresh ran): that says nothing about
        // access, so someone already in stays in, with whatever they were typing.
        setState((s) => (s === "ok" ? "ok" : "unreachable"));
      }
    }
  }, []);

  useEffect(() => {
    if (!firebaseConfigured()) return;
    return onIdTokenChanged(firebaseAuth(), (u) => {
      if (!u) {
        setAdmin(null);
        setExpired(false);
        setLeaving(false);
        return setState("anon");
      }
      void check(u);
    });
  }, [check]);

  useEffect(() => {
    const onExpired = () => setExpired(true);
    window.addEventListener(ADMIN_SESSION_EXPIRED, onExpired);
    return () => window.removeEventListener(ADMIN_SESSION_EXPIRED, onExpired);
  }, []);

  const retry = () => {
    const u = firebaseAuth().currentUser;
    if (!u) return setState("anon");
    setState("loading");
    void check(u);
  };

  useEffect(() => {
    // A scanned QR code opens a page of the console: signing in comes back to it.
    if (state === "anon" && !onLogin) {
      const here = window.location.pathname + window.location.search;
      router.replace(here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
    }
    if (state === "ok" && onLogin) router.replace(safeNext(new URLSearchParams(window.location.search).get("next")));
  }, [state, onLogin, router]);

  return (
    <div className="admin-ui isolate min-h-screen text-ink selection:bg-coral/25 selection:text-ink">
      {/* The warm canvas the glass frosts; fixed so it stays put while pages scroll. */}
      <div aria-hidden className="admin-canvas fixed inset-0 -z-10" />
      {/* Frosts the thin gap above the floating bars, so page text scrolling up never shows sharp there. */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-20 h-2 backdrop-blur-xl md:h-4" />
      {onLogin ? (
        children
      ) : state === "unreachable" ? (
        <main className="flex min-h-screen items-center justify-center p-4">
          <section role="alert" className="admin-float w-full max-w-sm rounded-2xl p-7 text-center">
            <h1 className="text-lg font-bold tracking-tight">Couldn’t reach EasyStay</h1>
            <p className="mt-1 text-sm text-muted-2">Check your connection and try again.</p>
            <Button className="mt-5" size="sm" onClick={retry}>Try again</Button>
          </section>
        </main>
      ) : state !== "ok" || !admin ? (
        <PageSpinner label="Checking access" />
      ) : (
        <AdminCtx.Provider value={admin}>
          <QueueCountsProvider>
            <Frame admin={admin}>{children}</Frame>
          </QueueCountsProvider>
        </AdminCtx.Provider>
      )}
      {/* Blocking, and it can't be dismissed: nothing on the page behind it will save until they sign in again. */}
      <AlertDialog.Root open={expired && state === "ok" && !onLogin}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-ink/40 backdrop-blur-[2px]" />
          <AlertDialog.Content className="admin-float fixed top-1/2 left-1/2 z-[60] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-2xl p-6 text-ink outline-none">
            <AlertDialog.Title className="text-lg font-bold tracking-tight">Your session ended</AlertDialog.Title>
            <AlertDialog.Description className="mt-1 text-sm text-muted-2">
              Sign in again. You’ll come back to this page, but anything not yet saved on it will need typing again.
            </AlertDialog.Description>
            <Button
              className="mt-5"
              size="sm"
              loading={leaving}
              onClick={() => {
                setLeaving(true);
                // Signing out sets "anon" above, and that sends the browser to /login?next=<this page and its query>.
                void signOut(firebaseAuth()).catch(() => setLeaving(false));
              }}
            >
              Sign in again
            </Button>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  );
}

function Frame({ admin, children }: { admin: Admin; children: React.ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [barTitle, setBarTitle] = useState<BarTitle | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const bar = useMemo(() => ({ set: setBarTitle, slot: actionsSlot }), [actionsSlot]);
  // Mounted only after sign-in on the client, so reading localStorage here can't mismatch the server render.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");
  const path = usePathname();
  useCommandShortcut(setPaletteOpen);

  // Scrolled down, the sticky bar keeps just the title: the description is for the top of the page.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Navigating from the drawer (phones and tablets) closes it.
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setDrawerOpen(false);
  }

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  };

  return (
    <div className="flex min-h-screen gap-4 p-2 animate-in fade-in-0 duration-300 ease-emphasized md:p-4">
      {/* Keyboard users skip the two dozen sidebar links. */}
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-white">
        Skip to content
      </a>
      {/* Laptops up: a blush glass sidebar that folds to an icon rail. On a tablet it would squeeze the page, so there the menu is the drawer. */}
      <aside
        className={`admin-chrome hidden shrink-0 flex-col rounded-2xl lg:sticky lg:top-4 lg:flex lg:h-[calc(100dvh-2rem)] motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out ${
          collapsed ? "lg:w-[4.75rem]" : "lg:w-64"
        }`}
        style={{ viewTransitionName: "dash-side" }}
      >
        <div className={`flex h-16 shrink-0 items-center border-b border-white/70 ${collapsed ? "justify-center" : "justify-between pr-2.5 pl-5"}`}>
          <Brand compact={collapsed} />
          {!collapsed && <CollapseButton collapsed={false} onClick={toggle} />}
        </div>
        <NavList compact={collapsed} path={path} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:thin]" />
        {/* Who's signed in sits at the foot of the sidebar; the rail stacks it with the way back out. */}
        <div className={`shrink-0 border-t border-white/70 ${collapsed ? "space-y-1 py-3" : "p-3"}`}>
          <AccountChip admin={admin} compact={collapsed} />
          {collapsed && <CollapseButton collapsed onClick={toggle} />}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {/* Top bar on the same blush glass: search across the console. */}
        <header className="admin-chrome sticky top-2 z-30 flex min-h-16 items-center gap-3 rounded-2xl px-3 md:top-4 md:px-4 md:py-2.5" style={{ viewTransitionName: "dash-bar" }}>
          <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogPrimitive.Trigger asChild>
              <button type="button" className={`press relative flex size-10 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-white/60 lg:hidden ${focusRing}`}>
                <Menu className="size-5" aria-hidden />
                <span className="sr-only">Open menu</span>
                <WaitingDot />
              </button>
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/30 duration-300 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                className="admin-float fixed inset-y-2 left-2 z-50 flex w-[min(20rem,85vw)] flex-col rounded-2xl text-ink outline-none duration-[380ms] ease-emphasized data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=closed]:duration-200 data-[state=closed]:ease-exit data-[state=open]:animate-in data-[state=open]:slide-in-from-left motion-reduce:fade-in-0 motion-reduce:fade-out-0 motion-reduce:[--tw-enter-translate-x:0] motion-reduce:[--tw-exit-translate-x:0]"
              >
                <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
                <div className="flex h-16 items-center justify-between border-b border-line pr-2.5 pl-5">
                  <Brand />
                  <DialogPrimitive.Close className={`press flex size-10 items-center justify-center rounded-xl text-muted-2 hover:bg-white/60 hover:text-ink ${focusRing}`}>
                    <X className="size-5" aria-hidden />
                    <span className="sr-only">Close menu</span>
                  </DialogPrimitive.Close>
                </div>
                <NavList path={path} className="flex-1 overflow-y-auto px-3 py-4" onNavigate={() => setDrawerOpen(false)} />
                <div className="border-t border-line p-3">
                  <AccountChip admin={admin} />
                </div>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <div className="md:hidden"><Brand compact /></div>

          {/* The page's title on the left (wider screens); search sits at the far right. */}
          <div className="hidden min-w-0 flex-1 md:block">
            {barTitle && (
              <>
                <h1 className="truncate text-lg leading-tight font-bold tracking-tight">{barTitle.title}</h1>
                {barTitle.description && !scrolled && <p className="mt-0.5 max-w-[75ch] max-xl:truncate text-[13px] leading-snug text-pretty text-muted-2">{barTitle.description}</p>}
              </>
            )}
          </div>

          {/* The page's actions (PageHeader's `actions`), portalled in on wider screens. */}
          <div ref={setActionsSlot} className="peer hidden shrink-0 items-center gap-2 md:flex md:empty:hidden" />

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search people, listings, pages"
            // Beside a page's actions there is only room for the icon until the bar is wide.
            className={`flex h-10 min-w-0 flex-1 items-center gap-3 rounded-full border border-white bg-white/80 px-4 text-left text-sm text-muted-2 shadow-[inset_0_1px_2px_rgb(30_27_31/0.05)] hover:bg-white md:w-56 md:flex-none xl:w-full xl:max-w-md md:max-xl:peer-[:not(:empty)]:w-10 md:max-xl:peer-[:not(:empty)]:justify-center md:max-xl:peer-[:not(:empty)]:px-0 md:max-xl:peer-[:not(:empty)]:[&>span]:hidden md:max-xl:peer-[:not(:empty)]:[&>kbd]:hidden ${focusRing}`}
          >
            <Search className="size-4 shrink-0 text-brand" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              <span className="sm:hidden">Search</span>
              <span className="hidden sm:inline">Search people, listings, pages…</span>
            </span>
            <ShortcutHint className="hidden text-muted-2 sm:max-md:inline xl:inline" />
          </button>
        </header>

        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-2 pt-2 pb-6 outline-none md:px-4 md:pt-4">
          <div className="mx-auto max-w-6xl">
            <BarTitleCtx.Provider value={bar}>{children}</BarTitleCtx.Provider>
          </div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

/** The public site's logo (mark + EasyStay) with an Admin tag. */
function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={compact ? "EasyStay Admin" : undefined}
      title={compact ? "EasyStay Admin" : undefined}
      className={`flex shrink-0 items-center gap-2.5 rounded-lg whitespace-nowrap text-ink no-underline hover:text-ink ${focusRing}`}
    >
      <Image src="/brand/logo-mark.png" alt="" width={34} height={30} className="h-auto w-[30px]" priority />
      {!compact && (
        <>
          <span className="text-[18px] font-extrabold tracking-tight">EasyStay</span>
          <span className="rounded-full bg-blush px-2 py-0.5 text-[11px] font-bold text-brand-dark">Admin</span>
        </>
      )}
    </Link>
  );
}

function CollapseButton({ collapsed, onClick }: { collapsed: boolean; onClick: () => void }) {
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={`press flex size-9 items-center justify-center rounded-lg text-muted-2 hover:bg-white/60 hover:text-ink ${collapsed ? "mx-auto" : ""} ${focusRing}`}
    >
      {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
      <span className="sr-only">{label}</span>
    </button>
  );
}

function NavList({ path, compact = false, className = "", onNavigate }: { path: string; compact?: boolean; className?: string; onNavigate?: () => void }) {
  const badges = useQueueBadges();
  return (
    <nav aria-label="Admin" className={className}>
      {SECTIONS.map((section) => (
        <div key={section.title ?? "home"} className="mb-3 last:mb-0">
          {section.title &&
            (compact ? <hr className="mx-3 mb-2 border-line" /> : <p className="px-3 pb-1.5 text-xs font-semibold text-muted-2">{section.title}</p>)}
          <ul className="space-y-0.5">
            {section.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(path, href);
              const badge = badges[href];
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={compact ? (badge ? `${label} (${badge.text} waiting)` : label) : undefined}
                    className={`relative flex h-9 items-center gap-3 rounded-xl text-sm font-medium whitespace-nowrap no-underline ${compact ? "justify-center" : "px-3"} ${
                      active
                        ? "bg-white text-brand-dark shadow-[0_6px_16px_-10px_rgb(168_30_51/0.5)] before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand before:animate-in before:zoom-in-0 before:duration-300 before:ease-emphasized motion-reduce:before:animate-none hover:text-brand-dark"
                        : "text-ink/80 hover:bg-white/55 hover:text-ink"
                    } ${focusRing}`}
                  >
                    <Icon className={`size-[18px] shrink-0 ${active ? "text-brand" : "text-muted-2"}`} aria-hidden />
                    {compact ? (
                      <>
                        <span className="sr-only">{label}</span>
                        {badge && <span className={`absolute top-1.5 right-3 size-2 rounded-full ${badge.urgent ? "bg-brand" : "bg-ink/40"}`} aria-hidden />}
                        {badge && <span className="sr-only">{badge.text} waiting</span>}
                      </>
                    ) : (
                      <>
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <CountBadge badge={badge} />
                      </>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** A dot on the phone menu button when any queue has work in it. */
function WaitingDot() {
  const badges = useQueueBadges();
  const all = Object.values(badges).filter(Boolean);
  if (all.length === 0) return null;
  const urgent = all.some((b) => b!.urgent);
  return (
    <>
      <span className={`absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-white ${urgent ? "bg-brand" : "bg-ink/50"}`} aria-hidden />
      <span className="sr-only">, work waiting</span>
    </>
  );
}

/** Who is signed in, with sign out. On the folded rail: the initial over the sign-out button. */
function AccountChip({ admin, compact = false }: { admin: Admin; compact?: boolean }) {
  const shown = admin.name ?? admin.email ?? "Admin";
  const initial = (
    <span
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white"
      title={compact ? `Signed in as ${shown}${admin.superAdmin ? " (super admin)" : ""}` : undefined}
      aria-hidden
    >
      {shown.charAt(0).toUpperCase()}
    </span>
  );
  const signOutButton = (
    <button
      type="button"
      onClick={() => signOut(firebaseAuth())}
      title="Sign out"
      className={`press flex size-9 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-white/70 hover:text-brand ${compact ? "mx-auto" : ""} ${focusRing}`}
    >
      <LogOut className="size-4" aria-hidden />
      <span className="sr-only">Sign out</span>
    </button>
  );
  if (compact) {
    return (
      <div className="flex flex-col items-center gap-1">
        {initial}
        <span className="sr-only">Signed in as {shown}</span>
        {signOutButton}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-white/45 p-1.5">
      {initial}
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-sm font-bold" title={shown}>{shown}</span>
        <span className="block truncate text-xs text-muted-2" title={admin.email ?? undefined}>{admin.superAdmin ? "Super admin" : "Admin"}{admin.name && admin.email ? ` · ${admin.email}` : ""}</span>
      </span>
      {signOutButton}
    </div>
  );
}
