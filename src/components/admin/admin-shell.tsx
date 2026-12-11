"use client";

import { onIdTokenChanged, signOut } from "firebase/auth";
import { LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "radix-ui";
import { createContext, useContext, useEffect, useState } from "react";
import { PageSpinner } from "@/components/ui/page-spinner";
import { adminFetch } from "@/lib/client/admin-api";
import { firebaseAuth, firebaseConfigured } from "@/lib/client/firebase";
import { CommandPalette, ShortcutHint, useCommandShortcut } from "./shell/command-palette";
import { SECTIONS, isActive } from "./shell/nav";
import { CountBadge, QueueCountsProvider, useQueueBadges } from "./shell/queue-counts";

type Admin = { uid: string; email: string | null; name: string | null };
const AdminCtx = createContext<Admin | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;

const COLLAPSED_KEY = "easystay-admin:sidebar-collapsed";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral";

/** Redirects to /login unless the signed-in user is confirmed as an admin by the API. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [state, setState] = useState<"loading" | "anon" | "ok">(firebaseConfigured() ? "loading" : "anon");
  const [admin, setAdmin] = useState<Admin | null>(null);
  const onLogin = path === "/login";

  useEffect(() => {
    if (!firebaseConfigured()) return;
    return onIdTokenChanged(firebaseAuth(), async (u) => {
      if (!u) {
        setAdmin(null);
        return setState("anon");
      }
      try {
        setAdmin(await adminFetch<Admin>("/me"));
        setState("ok");
      } catch {
        await signOut(firebaseAuth()); // signed in but not an admin (or session too old)
        setState("anon");
      }
    });
  }, []);

  useEffect(() => {
    if (state === "anon" && !onLogin) router.replace("/login");
    if (state === "ok" && onLogin) router.replace("/");
  }, [state, onLogin, router]);

  return (
    <div className="admin-ui isolate min-h-screen text-ink selection:bg-coral/25 selection:text-ink">
      {/* The canvas the glass floats on; fixed so it stays put while pages scroll. */}
      <div aria-hidden className="admin-canvas fixed inset-0 -z-10" />
      {onLogin ? (
        children
      ) : state !== "ok" || !admin ? (
        <PageSpinner label="Checking access" />
      ) : (
        <AdminCtx.Provider value={admin}>
          <QueueCountsProvider>
            <Frame admin={admin}>{children}</Frame>
          </QueueCountsProvider>
        </AdminCtx.Provider>
      )}
    </div>
  );
}

function Frame({ admin, children }: { admin: Admin; children: React.ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Mounted only after sign-in on the client, so reading localStorage here can't mismatch the server render.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");
  const path = usePathname();
  useCommandShortcut(setPaletteOpen);

  // Navigating from the phone drawer closes it.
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
    <div className="flex min-h-screen gap-4 p-2 md:p-4">
      {/* Desktop: a glass sidebar that folds to an icon rail. */}
      <aside
        className={`glass-chrome hidden shrink-0 flex-col rounded-[1.75rem] text-white md:sticky md:top-4 md:flex md:h-[calc(100dvh-2rem)] motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out ${
          collapsed ? "md:w-[4.75rem]" : "md:w-64"
        }`}
      >
        <div className={`flex h-[4.5rem] shrink-0 items-center ${collapsed ? "justify-center" : "justify-between pr-2.5 pl-4"}`}>
          <Brand compact={collapsed} subtitle />
          {!collapsed && <CollapseButton collapsed={false} onClick={toggle} />}
        </div>
        <NavList
          compact={collapsed}
          path={path}
          className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-3 [scrollbar-color:rgb(255_255_255/0.2)_transparent] [scrollbar-width:thin]"
        />
        <div className="shrink-0 p-3">
          {collapsed ? (
            <CollapseButton collapsed onClick={toggle} />
          ) : (
            <div className="rounded-2xl bg-white/[0.08] px-3 py-2.5 ring-1 ring-white/12 ring-inset">
              <p className="text-xs font-semibold text-white/60">Signed in as</p>
              <p className="truncate text-sm font-bold">{admin.name ?? admin.email}</p>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-3 md:gap-4">
        {/* Top bar: search across the console, and who's signed in. */}
        <header className="sticky top-2 z-30 flex items-center gap-2 md:static md:gap-3">
          <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogPrimitive.Trigger asChild>
              <button type="button" className={`glass-chrome relative flex size-12 shrink-0 items-center justify-center rounded-full text-white md:hidden ${focusRing}`}>
                <Menu className="size-5" aria-hidden />
                <span className="sr-only">Open menu</span>
                <WaitingDot />
              </button>
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                className="glass-dark fixed inset-y-2 left-2 z-50 flex w-[min(20rem,85vw)] flex-col rounded-[1.75rem] text-white outline-none data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:animate-in data-[state=open]:slide-in-from-left motion-reduce:animate-none"
              >
                <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
                <div className="flex h-[4.5rem] items-center justify-between pr-2.5 pl-4">
                  <Brand subtitle />
                  <DialogPrimitive.Close className={`flex size-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white ${focusRing}`}>
                    <X className="size-5" aria-hidden />
                    <span className="sr-only">Close menu</span>
                  </DialogPrimitive.Close>
                </div>
                <NavList path={path} className="flex-1 overflow-y-auto px-3 pb-4" />
                <div className="border-t border-white/10 p-3">
                  <AccountChip admin={admin} bare />
                </div>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className={`glass-chrome flex h-12 min-w-0 flex-1 items-center gap-3 rounded-full px-5 text-left text-sm text-white/70 hover:text-white md:max-w-2xl ${focusRing}`}
          >
            <Search className="size-[18px] shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              <span className="sm:hidden">Search</span>
              <span className="hidden sm:inline">Search people, listings, pages…</span>
            </span>
            <ShortcutHint className="hidden text-white/55 sm:inline" />
          </button>

          <div className="ml-auto hidden md:block">
            <AccountChip admin={admin} />
          </div>
        </header>

        {/* Every page sits on one frosted sheet. */}
        <main className="glass-sheet min-w-0 flex-1 rounded-[2rem] p-5 md:p-9">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

function Brand({ compact = false, subtitle = false }: { compact?: boolean; subtitle?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={compact ? "EasyStay Admin" : undefined}
      title={compact ? "EasyStay Admin" : undefined}
      className={`rounded-xl whitespace-nowrap text-white no-underline hover:text-white ${focusRing}`}
    >
      <span className="flex items-center gap-3">
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-[14px] bg-coral text-lg font-extrabold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_8px_18px_-6px_rgb(255_77_99/0.8)]"
          aria-hidden
        >
          E
        </span>
        {!compact && (
          <span className="leading-tight">
            <span className="block text-[15px] font-extrabold">EasyStay Admin</span>
            {subtitle && <span className="block text-xs font-medium text-white/60">Control centre</span>}
          </span>
        )}
      </span>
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
      className={`flex size-9 items-center justify-center rounded-full text-white/60 hover:bg-white/12 hover:text-white ${collapsed ? "mx-auto" : ""} ${focusRing}`}
    >
      {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
      <span className="sr-only">{label}</span>
    </button>
  );
}

function NavList({ path, compact = false, className = "" }: { path: string; compact?: boolean; className?: string }) {
  const badges = useQueueBadges();
  return (
    <nav aria-label="Admin" className={className}>
      {SECTIONS.map((section) => (
        <div key={section.title ?? "home"} className="mb-4 last:mb-0">
          {section.title &&
            (compact ? <hr className="mx-3 mb-2 border-white/12" /> : <p className="px-3 pb-1.5 text-xs font-semibold text-white/55">{section.title}</p>)}
          <ul className="space-y-1">
            {section.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(path, href);
              const badge = badges[href];
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    title={compact ? (badge ? `${label} (${badge.text} waiting)` : label) : undefined}
                    className={`relative flex h-10 items-center gap-3 rounded-full text-sm font-semibold whitespace-nowrap no-underline ${compact ? "justify-center" : "px-3.5"} ${
                      active
                        ? "bg-white/18 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_0_0_1px_rgb(255_255_255/0.22),0_10px_24px_-12px_rgb(20_5_12/0.7)] hover:text-white"
                        : "text-white/75 hover:bg-white/10 hover:text-white"
                    } ${focusRing}`}
                  >
                    <Icon className="size-[18px] shrink-0" aria-hidden />
                    {compact ? (
                      <>
                        <span className="sr-only">{label}</span>
                        {badge && <span className={`absolute top-1.5 right-3 size-2 rounded-full ${badge.urgent ? "bg-coral" : "bg-white"}`} aria-hidden />}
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
      <span className={`absolute top-2.5 right-2.5 size-2 rounded-full ring-2 ring-[#3a1420] ${urgent ? "bg-coral" : "bg-white"}`} aria-hidden />
      <span className="sr-only">, work waiting</span>
    </>
  );
}

/** Who is signed in, with sign out. A glass chip on the canvas; `bare` inside the phone drawer. */
function AccountChip({ admin, bare = false }: { admin: Admin; bare?: boolean }) {
  const shown = admin.name ?? admin.email ?? "Admin";
  return (
    <div className={`flex items-center gap-3 rounded-full p-1.5 text-white ${bare ? "" : "glass-chrome"}`}>
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-coral text-sm font-extrabold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]"
        aria-hidden
      >
        {shown.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block max-w-[14rem] truncate text-sm font-bold">{shown}</span>
        <span className="block text-xs text-white/60">Admin</span>
      </span>
      <button
        type="button"
        onClick={() => signOut(firebaseAuth())}
        title="Sign out"
        className={`flex size-9 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/14 hover:text-white ${focusRing}`}
      >
        <LogOut className="size-4" aria-hidden />
        <span className="sr-only">Sign out</span>
      </button>
    </div>
  );
}
