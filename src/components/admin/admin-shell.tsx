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

  if (onLogin) return <>{children}</>;
  if (state !== "ok" || !admin) return <PageSpinner label="Checking access" />;

  return (
    <AdminCtx.Provider value={admin}>
      <QueueCountsProvider>
        <Frame admin={admin}>{children}</Frame>
      </QueueCountsProvider>
    </AdminCtx.Provider>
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
  const openSearch = () => setPaletteOpen(true);

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Desktop: sticky sidebar that folds to an icon rail. */}
      <aside
        className={`hidden shrink-0 bg-ink text-white md:sticky md:top-0 md:flex md:h-screen md:flex-col motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out ${
          collapsed ? "md:w-[4.5rem]" : "md:w-64"
        }`}
      >
        <div className={`flex h-16 shrink-0 items-center ${collapsed ? "justify-center" : "justify-between pr-2 pl-5"}`}>
          <Brand compact={collapsed} />
          {!collapsed && <CollapseButton collapsed={false} onClick={toggle} />}
        </div>
        <div className="px-3">
          <SearchButton compact={collapsed} onClick={openSearch} />
        </div>
        <NavList compact={collapsed} path={path} className="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-3 [scrollbar-width:thin] [scrollbar-color:rgb(255_255_255/0.15)_transparent]" />
        <div className="shrink-0 border-t border-white/10 p-2">
          {collapsed && <CollapseButton collapsed onClick={toggle} />}
          <AccountRow admin={admin} compact={collapsed} />
        </div>
      </aside>

      {/* Phones: a slim top bar; the full menu opens as a drawer. */}
      <header className="sticky top-0 z-30 flex h-14 items-center gap-1 bg-ink px-2 text-white md:hidden">
        <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DialogPrimitive.Trigger asChild>
            <button type="button" className={`relative flex size-10 items-center justify-center rounded-lg hover:bg-white/10 ${focusRing}`}>
              <Menu className="size-5" aria-hidden />
              <span className="sr-only">Open menu</span>
              <WaitingDot />
            </button>
          </DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/40 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
            <DialogPrimitive.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] flex-col bg-ink text-white shadow-2xl outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left motion-reduce:animate-none"
            >
              <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
              <div className="flex h-14 items-center justify-between pr-2 pl-5">
                <Brand />
                <DialogPrimitive.Close className={`flex size-10 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white ${focusRing}`}>
                  <X className="size-5" aria-hidden />
                  <span className="sr-only">Close menu</span>
                </DialogPrimitive.Close>
              </div>
              <NavList path={path} className="flex-1 overflow-y-auto px-3 pt-2 pb-4" />
              <div className="border-t border-white/10 p-3">
                <AccountRow admin={admin} />
              </div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
        <div className="flex-1 pl-1"><Brand /></div>
        <button type="button" onClick={openSearch} className={`flex size-10 items-center justify-center rounded-lg hover:bg-white/10 ${focusRing}`}>
          <Search className="size-5" aria-hidden />
          <span className="sr-only">Search</span>
        </button>
      </header>

      <main className="min-w-0 flex-1 bg-muted/40 p-4 md:p-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" aria-label={compact ? "EasyStay Admin" : undefined} title={compact ? "EasyStay Admin" : undefined} className={`text-lg font-extrabold whitespace-nowrap text-white no-underline ${focusRing} rounded-md`}>
      {compact ? (
        <span className="flex size-9 items-center justify-center rounded-lg bg-coral text-base text-white" aria-hidden>
          E
        </span>
      ) : (
        <>EasyStay <span className="text-coral">Admin</span></>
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
      className={`flex size-9 items-center justify-center rounded-lg text-white/55 hover:bg-white/10 hover:text-white ${collapsed ? "mx-auto mb-1" : ""} ${focusRing}`}
    >
      {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
      <span className="sr-only">{label}</span>
    </button>
  );
}

function SearchButton({ compact, onClick }: { compact: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={compact ? "Search (⌘K)" : undefined}
      className={`flex h-10 w-full items-center gap-2.5 rounded-lg bg-white/8 text-sm text-white/60 ring-1 ring-white/10 ring-inset hover:bg-white/12 hover:text-white ${
        compact ? "justify-center" : "px-3"
      } ${focusRing}`}
    >
      <Search className="size-4 shrink-0" aria-hidden />
      {compact ? <span className="sr-only">Search</span> : <><span className="flex-1 text-left">Search</span><ShortcutHint className="text-white/50" /></>}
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
            (compact ? <hr className="mx-2 mb-2 border-white/10" /> : <p className="px-3 pb-1 text-xs font-semibold text-white/45">{section.title}</p>)}
          <ul className="space-y-0.5">
            {section.items.map(({ href, label, icon: Icon }) => {
              const active = isActive(path, href);
              const badge = badges[href];
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    title={compact ? (badge ? `${label} (${badge.text} waiting)` : label) : undefined}
                    className={`relative flex h-9 items-center gap-3 rounded-lg text-sm font-semibold whitespace-nowrap no-underline ${compact ? "justify-center" : "px-3"} ${
                      active ? "bg-white/12 text-white" : "text-white/70 hover:bg-white/8 hover:text-white"
                    } ${focusRing}`}
                  >
                    <Icon className={`size-[18px] shrink-0 ${active ? "text-coral" : ""}`} aria-hidden />
                    {compact ? (
                      <>
                        <span className="sr-only">{label}</span>
                        {badge && <span className={`absolute top-1.5 right-2 size-2 rounded-full ${badge.urgent ? "bg-coral" : "bg-white/70"}`} aria-hidden />}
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
      <span className={`absolute top-2 right-2 size-2 rounded-full ring-2 ring-ink ${urgent ? "bg-coral" : "bg-white"}`} aria-hidden />
      <span className="sr-only">, work waiting</span>
    </>
  );
}

function AccountRow({ admin, compact = false }: { admin: Admin; compact?: boolean }) {
  const initial = (admin.name ?? admin.email ?? "A").charAt(0).toUpperCase();
  const signOutButton = (
    <button
      type="button"
      onClick={() => signOut(firebaseAuth())}
      title="Sign out"
      className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white ${focusRing}`}
    >
      <LogOut className="size-4" aria-hidden />
      <span className="sr-only">Sign out</span>
    </button>
  );
  if (compact) return <div className="flex justify-center">{signOutButton}</div>;
  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-1.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-coral text-sm font-extrabold text-white" aria-hidden>
        {initial}
      </span>
      <span className="min-w-0 flex-1">
        {admin.name && <span className="block truncate text-sm font-semibold">{admin.name}</span>}
        <span className="block truncate text-xs text-white/60">{admin.email}</span>
      </span>
      {signOutButton}
    </div>
  );
}
