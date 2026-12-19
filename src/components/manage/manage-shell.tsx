"use client";

import {
  ArrowLeft, Armchair, BadgeCheck, BedDouble, Bell, Building2, CalendarClock, ChartNoAxesCombined, ContactRound, DoorOpen, FileDown, IndianRupee, KeyRound, LayoutDashboard, LogOut, Megaphone, Menu,
  MessageSquareWarning, PanelLeftClose, PanelLeftOpen, Pin, Plane, ReceiptIndianRupee, Settings, ShieldCheck, UserRound, UsersRound, X, Zap, type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Dialog as DialogPrimitive } from "radix-ui";
import { createContext, useContext, useEffect, useState } from "react";
import { NotOwnerYet } from "@/components/auth/guards";
import { LoginPanel } from "@/components/auth/login-panel";
import { PageSpinner } from "@/components/ui/page-spinner";
import { useAuth } from "@/hooks/use-auth";
import { complaintWaiting, visitNeedsAnswer } from "@/lib/manage/community";
import { isActive as staying, monthKey, unpaidMonths } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";
import { stayEnded } from "@/lib/stay/stay";
import type { Me } from "@/types/api";
import { CaretakingPanel } from "./caretaking";
import { ManageProvider, useManage } from "./manage-context";

/** `owner`: only for someone with properties of their own (plans, visits, listings and owner settings aren't a caretaker's).
 * `whole`: a premium page that is closed entirely without a plan, not just read-only.
 * `notTenant`: not offered to a caretaker who lives somewhere as a tenant (as on the public site). */
type NavItem = { href: string; label: string; icon: LucideIcon; premium?: boolean; whole?: boolean; owner?: boolean; notTenant?: boolean };
const SECTIONS: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/manage", label: "Overview", icon: LayoutDashboard }] },
  {
    title: "Property",
    items: [
      { href: "/manage/properties", label: "Properties", icon: Building2 },
      { href: "/manage/rooms", label: "Rooms & beds", icon: BedDouble },
      { href: "/manage/inventory", label: "Inventory", icon: Armchair, premium: true },
      { href: "/manage/staff", label: "Staff", icon: ContactRound, premium: true },
    ],
  },
  {
    title: "Tenants",
    items: [
      { href: "/manage/tenants", label: "Current tenants", icon: UsersRound },
      { href: "/manage/tenants/moved-out", label: "Moved out", icon: DoorOpen },
      { href: "/manage/complaints", label: "Complaints", icon: MessageSquareWarning },
      { href: "/manage/notices", label: "Notice board", icon: Pin },
      { href: "/manage/away", label: "Away & meals", icon: Plane },
    ],
  },
  {
    title: "Money",
    items: [
      { href: "/manage/rent", label: "Rent", icon: IndianRupee },
      { href: "/manage/expenses", label: "Expenses & profit", icon: ReceiptIndianRupee, premium: true },
      { href: "/manage/electricity", label: "Electricity", icon: Zap, premium: true },
      { href: "/manage/analytics", label: "Analytics", icon: ChartNoAxesCombined, premium: true, whole: true },
      { href: "/manage/reports", label: "Reports", icon: FileDown, premium: true, whole: true },
    ],
  },
  {
    title: "Online",
    items: [
      { href: "/manage/listings", label: "My listings", icon: Megaphone, owner: true },
      { href: "/manage/visits", label: "Visits & waitlist", icon: CalendarClock, owner: true },
      { href: "/manage/verification", label: "Verification & safety", icon: ShieldCheck, owner: true },
    ],
  },
  {
    title: "Account",
    items: [
      { href: "/manage/profile", label: "Profile", icon: UserRound },
      { href: "/manage/settings", label: "Owner settings", icon: Settings, owner: true },
      { href: "/manage/notifications", label: "Notifications", icon: Bell },
      { href: "/manage/plans", label: "Plans", icon: BadgeCheck, owner: true },
      { href: "/manage/caretaking", label: "Caretaker invites", icon: KeyRound, notTenant: true },
    ],
  },
];
const NAV = SECTIONS.flatMap((s) => s.items);
const matches = (path: string, href: string) => (href === "/manage" ? path === href : path === href || path.startsWith(`${href}/`));
/** The item for this page: the longest match, so Moved out doesn't also light up Current tenants. */
const isActive = (path: string, href: string) => matches(path, href) && !NAV.some((i) => i.href.length > href.length && matches(path, i.href));
/** A past tenant's page sits under /manage/tenants/<id>, but belongs with Moved out in the menu. */
function navPath(path: string, data: Dashboard | null): string {
  const id = /^\/manage\/tenants\/([^/]+)$/.exec(path)?.[1];
  const t = id && id !== "moved-out" ? data?.tenancies.find((x) => x.id === id) : undefined;
  return t && !staying(t) ? `/manage/tenants/moved-out/${t.id}` : path;
}

/** A page's title and one line about it, shown at the left of the top bar on wider screens. */
type BarTitle = { title: string; description?: string };
const BarTitleCtx = createContext<(t: BarTitle | null) => void>(() => {});
export function useBarTitle(title: string, description?: string) {
  const set = useContext(BarTitleCtx);
  useEffect(() => {
    set({ title, description });
    return () => set(null);
  }, [set, title, description]);
}

const COLLAPSED_KEY = "easystay-manage:sidebar-collapsed";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";

/**
 * The property management dashboard, in the admin console's frame: sign-in first, then verified
 * owners and the caretakers they invited. Everyone else sees where they stand.
 */
export function ManageShell({ children }: { children: React.ReactNode }) {
  const { ready, user, me } = useAuth();
  const [step, setStep] = useState<"choose" | "name">("choose");
  const waiting = !ready || (!!user && !me);

  return (
    <div className="admin-ui isolate min-h-screen text-ink selection:bg-coral/25 selection:text-ink">
      <div aria-hidden className="admin-canvas fixed inset-0 -z-10" />
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-20 h-2 backdrop-blur-xl md:h-4" />
      {waiting ? (
        <PageSpinner label="Opening your dashboard" />
      ) : !user || !me || step === "name" ? (
        <Gate>
          <LoginPanel step={step} onStep={setStep} onDone={() => setStep("choose")} copy={{ title: "Sign in to manage your properties", subtitle: "Rooms, tenants and rent in one place, in step with the EasyStay app." }} />
        </Gate>
      ) : (
        <ManageProvider uid={me.id} isOwner={me.ownerToolsOn}>
          <Admit me={me}>{children}</Admit>
        </ManageProvider>
      )}
    </div>
  );
}

const Gate = ({ children }: { children: React.ReactNode }) => (
  <main className="flex min-h-screen items-center justify-center p-4">
    <div className="admin-float w-full max-w-md rounded-2xl p-7">{children}</div>
  </main>
);

/**
 * Opens the dashboard for an owner, or for someone who looks after at least one place for an owner.
 * Anyone else sees how to become an owner, and any caretaker invites waiting for their email.
 */
function Admit({ me, children }: { me: Me; children: React.ReactNode }) {
  const { isOwner, caring } = useManage();
  if (isOwner || (caring && caring.working.length > 0)) return <Frame me={me}>{children}</Frame>;
  if (!caring) return <PageSpinner label="Opening your dashboard" />;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center gap-4 p-4 py-10">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Looking after a place for its owner?</h1>
        <p className="mt-1 text-sm text-muted-2">Accept the owner’s invite and its rooms, tenants and rent open here.</p>
      </div>
      <div>
        <CaretakingPanel links={false} />
      </div>
      <div className="[&>div]:p-0">
        <NotOwnerYet me={me} />
      </div>
      <Link href="/" className="flex items-center justify-center gap-1.5 text-sm font-bold">
        <ArrowLeft className="size-4" aria-hidden /> Back to EasyStay
      </Link>
    </main>
  );
}

/**
 * Whether `uid` lives somewhere as a tenant now (linked, no move-out recorded). The dashboard doesn't
 * load My Stay otherwise, so this reads just the stay; false until it has loaded.
 */
function useLivingAsTenant(uid: string): boolean {
  const [living, setLiving] = useState<{ uid: string; living: boolean } | null>(null);
  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    void import("@/lib/stay/client").then(({ makeStayRepo }) => {
      if (cancelled) return;
      stop = makeStayRepo().observeStay(uid, (stay) => setLiving({ uid, living: stay !== null && !stayEnded(stay) }));
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [uid]);
  return living?.uid === uid && living.living;
}

function Frame({ me, children }: { me: Me; children: React.ReactNode }) {
  const { isOwner } = useManage();
  // Owners keep Caretaker invites: it is also where they see who looks after their places.
  const tenantCaretaker = useLivingAsTenant(me.id) && !isOwner;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [barTitle, setBarTitle] = useState<BarTitle | null>(null);
  // Mounted only after sign-in on the client, so reading localStorage here can't mismatch the server render.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");
  const path = usePathname();

  // Navigating from the phone drawer closes it.
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setDrawerOpen(false);
  }

  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });

  return (
    <div className="flex min-h-screen gap-4 p-2 animate-in fade-in-0 duration-300 ease-emphasized md:p-4">
      <aside
        className={`admin-chrome hidden shrink-0 flex-col rounded-2xl md:sticky md:top-4 md:flex md:h-[calc(100dvh-2rem)] motion-safe:transition-[width] motion-safe:duration-200 motion-safe:ease-out ${
          collapsed ? "md:w-[4.75rem]" : "md:w-64"
        }`}
        style={{ viewTransitionName: "dash-side" }}
      >
        <div className={`flex h-16 shrink-0 items-center border-b border-white/70 ${collapsed ? "justify-center" : "justify-between pr-2.5 pl-5"}`}>
          <Brand compact={collapsed} />
          {!collapsed && <CollapseButton collapsed={false} onClick={toggle} />}
        </div>
        <NavList compact={collapsed} path={path} tenant={tenantCaretaker} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:thin]" />
        <div className={`shrink-0 border-t border-white/70 ${collapsed ? "space-y-1 py-3" : "p-3"}`}>
          <AccountChip me={me} compact={collapsed} />
          {collapsed && <CollapseButton collapsed onClick={toggle} />}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <header className="admin-chrome sticky top-2 z-30 flex h-16 items-center gap-3 rounded-2xl px-3 md:top-4 md:px-4" style={{ viewTransitionName: "dash-bar" }}>
          <DialogPrimitive.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogPrimitive.Trigger asChild>
              <button type="button" className={`press flex size-10 shrink-0 items-center justify-center rounded-xl text-ink hover:bg-white/60 md:hidden ${focusRing}`}>
                <Menu className="size-5" aria-hidden />
                <span className="sr-only">Open menu</span>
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
                <NavList path={path} tenant={tenantCaretaker} className="flex-1 overflow-y-auto px-3 py-4" />
                <div className="border-t border-line p-3">
                  <AccountChip me={me} />
                </div>
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <div className="md:hidden"><Brand compact /></div>

          <div className="min-w-0 flex-1">
            {barTitle && (
              <div className="hidden md:block">
                <h1 className="truncate text-lg leading-tight font-bold tracking-tight">{barTitle.title}</h1>
                {barTitle.description && <p className="truncate text-xs text-muted-2">{barTitle.description}</p>}
              </div>
            )}
          </div>

          <Link
            href="/"
            className={`flex h-10 shrink-0 items-center gap-2 rounded-full border border-white bg-white/80 px-4 text-sm font-semibold text-ink no-underline hover:bg-white hover:text-ink ${focusRing}`}
          >
            <ArrowLeft className="size-4 text-brand" aria-hidden />
            <span className="max-sm:sr-only">Back to EasyStay</span>
          </Link>
        </header>

        <main className="min-w-0 flex-1 px-2 pt-2 pb-6 md:px-4 md:pt-4">
          <div className="mx-auto max-w-6xl">
            <BarTitleCtx.Provider value={setBarTitle}>{children}</BarTitleCtx.Provider>
          </div>
        </main>
      </div>
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/manage"
      aria-label={compact ? "EasyStay Manage" : undefined}
      title={compact ? "EasyStay Manage" : undefined}
      className={`flex shrink-0 items-center gap-2.5 rounded-lg whitespace-nowrap text-ink no-underline hover:text-ink ${focusRing}`}
    >
      <Image src="/brand/logo-mark.png" alt="" width={34} height={30} className="h-auto w-[30px]" priority />
      {!compact && (
        <>
          <span className="text-[18px] font-extrabold tracking-tight">EasyStay</span>
          <span className="rounded-full bg-blush px-2 py-0.5 text-[11px] font-bold text-brand-dark">Manage</span>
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

/**
 * What waits on each page: tenants with unpaid rent (and rent they reported paying), move-out
 * dates to confirm, complaints waiting for an answer and visit requests.
 */
function useBadges(): Record<string, { text: string; urgent: boolean } | undefined> {
  const { data, now, rentToConfirm, complaints, visits } = useManage();
  if (!data) return {};
  const current = data.tenancies.filter(staying);
  const month = monthKey(now);
  const due = current.filter((t) => unpaidMonths(t, now).length > 0);
  const overdue = due.some((t) => unpaidMonths(t, now).some((m) => m !== month));
  const notices = current.filter((t) => t.notice && !t.notice.confirmed).length;
  const badge = (n: number, urgent = false) => (n > 0 ? { text: n > 99 ? "99+" : String(n), urgent } : undefined);
  return {
    "/manage/rent": badge(rentToConfirm.length || due.length, rentToConfirm.length > 0 || overdue),
    "/manage/tenants": badge(notices, true),
    "/manage/complaints": badge(complaints.filter(complaintWaiting).length, true),
    "/manage/visits": badge(visits.filter((v) => visitNeedsAnswer(v, now)).length, true),
  };
}

function NavList({ path, compact = false, tenant = false, className = "" }: { path: string; compact?: boolean; tenant?: boolean; className?: string }) {
  const badges = useBadges();
  const { premiumLocked, isOwner, data, scope } = useManage();
  const here = navPath(path, data);
  const shown = (i: NavItem) => (isOwner || !i.owner) && !(tenant && i.notTenant);
  return (
    <nav aria-label="Manage" className={className}>
      {SECTIONS.filter((s) => s.items.some(shown)).map((section) => (
        <div key={section.title ?? "home"} className="mb-3 last:mb-0">
          {section.title &&
            (compact ? <hr className="mx-3 mb-2 border-line" /> : <p className="px-3 pb-1.5 text-xs font-semibold text-muted-2">{section.title}</p>)}
          <ul className="space-y-0.5">
            {section.items.filter(shown).map(({ href, label, icon: Icon, premium, whole }) => {
              const active = isActive(here, href);
              const badge = badges[href];
              const locked = premium === true && premiumLocked && (whole === true || scope.cared.length === 0);
              return (
                <li key={href}>
                  <Link
                    href={href}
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
                        {locked && <span className="rounded-full bg-ink/[0.07] px-1.5 py-0.5 text-[10px] font-bold text-muted-2">Premium</span>}
                        {badge && (
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${badge.urgent ? "bg-brand text-white" : "bg-ink/10 text-ink"}`}>
                            {badge.text}
                            <span className="sr-only"> waiting</span>
                          </span>
                        )}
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

function AccountChip({ me, compact = false }: { me: Me; compact?: boolean }) {
  const { signOut } = useAuth();
  const { isOwner } = useManage();
  const shown = me.displayName || me.email || (isOwner ? "Owner" : "Caretaker");
  const initial = (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white" aria-hidden>
      {shown.charAt(0).toUpperCase()}
    </span>
  );
  const signOutButton = (
    <button
      type="button"
      onClick={() => void signOut()}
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
        <Link href="/manage/profile" title={`${shown}: open your profile`} className={`rounded-full ${focusRing}`}>
          {initial}
          <span className="sr-only">Signed in as {shown}: open your profile</span>
        </Link>
        {signOutButton}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2.5 rounded-xl bg-white/45 p-1.5">
      {initial}
      <Link href="/manage/profile" className={`min-w-0 flex-1 rounded-lg leading-tight text-ink no-underline hover:text-brand-dark ${focusRing}`}>
        <span className="block truncate text-sm font-bold" title={shown}>{shown}</span>
        <span className="block text-xs text-muted-2">{isOwner ? "Owner" : "Caretaker"}</span>
        <span className="sr-only">: open your profile</span>
      </Link>
      {signOutButton}
    </div>
  );
}
