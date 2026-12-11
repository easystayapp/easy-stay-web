"use client";

import { onIdTokenChanged, signOut } from "firebase/auth";
import { Building2, CreditCard, Flag, LayoutDashboard, LogOut, Scale, ScrollText, ShieldCheck, UserPlus, UsersRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { PageSpinner } from "@/components/ui/page-spinner";
import { adminFetch } from "@/lib/client/admin-api";
import { firebaseAuth, firebaseConfigured } from "@/lib/client/firebase";

type NavItem = { href: string; label: string; icon: LucideIcon };

/** Sidebar sections. The first has no heading: it's the home page. */
const SECTIONS: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Overview", icon: LayoutDashboard }] },
  {
    title: "Queues",
    items: [
      { href: "/owner-requests", label: "Owner requests", icon: UserPlus },
      { href: "/plan-requests", label: "Plan requests", icon: CreditCard },
      { href: "/reports", label: "Reported listings", icon: Flag },
      { href: "/cases", label: "Grievances & takedowns", icon: Scale },
      { href: "/verifications", label: "Verification queue", icon: ShieldCheck },
    ],
  },
  {
    title: "Manage",
    items: [
      { href: "/listings", label: "Listings", icon: Building2 },
      { href: "/users", label: "Users", icon: UsersRound },
    ],
  },
  { title: "Records", items: [{ href: "/audit", label: "Audit log", icon: ScrollText }] },
];

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

type Admin = { uid: string; email: string | null; name: string | null };
const AdminCtx = createContext<Admin | null>(null);
export const useAdmin = () => useContext(AdminCtx)!;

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

  useEffect(() => {
    // On phones the nav is a scrolling row: keep the current page's tab in view.
    document.querySelector('nav[aria-label="Admin"] [aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [path, state]);

  if (onLogin) return <>{children}</>;
  if (state !== "ok" || !admin) return <PageSpinner label="Checking access" />;

  return (
    <AdminCtx.Provider value={admin}>
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="bg-ink text-white md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col">
          <div className="flex items-center justify-between gap-3 px-4 pt-4 md:px-5 md:pt-6">
            <Link href="/" className="text-lg font-extrabold text-white no-underline">
              EasyStay <span className="text-coral">Admin</span>
            </Link>
            <button
              type="button"
              onClick={() => signOut(firebaseAuth())}
              className="flex size-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-coral md:hidden"
            >
              <LogOut className="size-4" aria-hidden />
              <span className="sr-only">Sign out</span>
            </button>
          </div>

          <nav aria-label="Admin" className="flex gap-1 overflow-x-auto px-4 py-3 [scrollbar-width:none] md:mt-6 md:flex-1 md:flex-col md:gap-6 md:overflow-y-auto md:px-3 md:py-0">
            {SECTIONS.map((section, i) => (
              <div key={section.title ?? "home"} className={`flex shrink-0 gap-1 md:flex-col ${i > 0 ? "border-l border-white/15 pl-1 md:border-l-0 md:pl-0" : ""}`}>
                {section.title && <p className="hidden px-3 pb-1 text-xs font-semibold text-white/45 md:block">{section.title}</p>}
                {section.items.map(({ href, label, icon: Icon }) => {
                  const active = isActive(path, href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap no-underline focus-visible:outline-2 focus-visible:outline-coral ${
                        active ? "bg-white/12 text-white" : "text-white/70 hover:bg-white/8 hover:text-white"
                      }`}
                    >
                      <Icon className={`size-4 shrink-0 ${active ? "text-coral" : ""}`} aria-hidden />
                      {label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="hidden border-t border-white/10 p-3 md:block">
            <div className="flex items-center gap-3 rounded-lg px-2 py-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-coral text-sm font-extrabold text-white" aria-hidden>
                {(admin.name ?? admin.email ?? "A").charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                {admin.name && <span className="block truncate text-sm font-semibold">{admin.name}</span>}
                <span className="block truncate text-xs text-white/60">{admin.email}</span>
              </span>
              <button
                type="button"
                onClick={() => signOut(firebaseAuth())}
                className="flex size-8 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-coral"
              >
                <LogOut className="size-4" aria-hidden />
                <span className="sr-only">Sign out</span>
              </button>
            </div>
          </div>
        </aside>
        <main className="min-w-0 flex-1 bg-muted/40 p-4 md:p-8">{children}</main>
      </div>
    </AdminCtx.Provider>
  );
}
