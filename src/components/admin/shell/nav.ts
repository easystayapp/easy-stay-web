import {
  BedDouble, BadgeIndianRupee, Building, Building2, CreditCard, DoorOpen, Flag, HousePlus, MapPinned, NotebookPen, ShieldUser, IndianRupee, LayoutDashboard, ListChecks, Scale, ScrollText, ShieldCheck, UserPlus, UserRoundCheck, UsersRound, type LucideIcon,
} from "lucide-react";
import type { AdminAttention } from "@/types/api";

export type NavItem = { href: string; label: string; icon: LucideIcon };

/** Sidebar sections. The first has no heading: it's the home page. */
export const SECTIONS: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Overview", icon: LayoutDashboard }] },
  {
    title: "Owners",
    items: [
      { href: "/owners", label: "Owners", icon: UserRoundCheck },
      { href: "/owner-requests", label: "Owner requests", icon: UserPlus },
      { href: "/plan-requests", label: "Plan requests", icon: CreditCard },
      { href: "/revenue", label: "Payments & revenue", icon: IndianRupee },
      { href: "/verifications", label: "Verification queue", icon: ShieldCheck },
    ],
  },
  {
    title: "Field team",
    items: [{ href: "/field", label: "Add properties", icon: HousePlus }],
  },
  {
    title: "PGs & tenants",
    items: [
      { href: "/buildings", label: "PGs & buildings", icon: Building },
      { href: "/tenants", label: "Current stays", icon: BedDouble },
      { href: "/tenants/moved-out", label: "Moved out", icon: DoorOpen },
    ],
  },
  {
    title: "Safety",
    items: [
      { href: "/reports", label: "Reported listings", icon: Flag },
      { href: "/cases", label: "Grievances & takedowns", icon: Scale },
    ],
  },
  {
    title: "Manage",
    items: [
      { href: "/listings", label: "Listings", icon: Building2 },
      { href: "/users", label: "All users", icon: UsersRound },
      { href: "/plans", label: "Plans", icon: BadgeIndianRupee },
      { href: "/plan-features", label: "Plan features", icon: ListChecks },
      { href: "/cities", label: "Cities & localities", icon: MapPinned },
      { href: "/content", label: "Site pages & messages", icon: NotebookPen },
      { href: "/team", label: "Admin team", icon: ShieldUser },
      { href: "/audit", label: "Audit log", icon: ScrollText },
    ],
  },
];

export const NAV_ITEMS = SECTIONS.flatMap((s) => s.items);

const matches = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** The item for this page: the longest match, so /tenants/moved-out doesn't also light up /tenants. */
export const isActive = (path: string, href: string) => {
  if (!matches(path, href)) return false;
  return !NAV_ITEMS.some((i) => i.href.length > href.length && matches(path, i.href));
};

export type Badge = { text: string; urgent: boolean };

const badge = (n: number | null | undefined, capped: boolean, urgent = false): Badge | undefined =>
  n == null || n <= 0 ? undefined : { text: n > 99 || (capped && n >= 100) ? "99+" : String(n), urgent };

/** What waits in each queue, keyed by the page that clears it. Empty or uncounted queues get no badge. */
export function queueBadges(a: AdminAttention, capped: boolean): Record<string, Badge | undefined> {
  const pressing = (a.overdueCases ?? 0) > 0 || (a.takedownsOpen ?? 0) > 0;
  return {
    "/owner-requests": badge(a.ownerRequests, capped),
    "/plan-requests": badge(a.planRequests, capped),
    "/reports": badge(a.openReports, capped),
    "/cases": badge(Math.max(a.openCases ?? 0, a.takedownsOpen ?? 0), capped, pressing),
    "/verifications": badge(a.pendingVerifications, capped),
  };
}

export type Lookup = { label: string; href: string };

/** What the command palette can look up from what was typed: users by email, phone or name; anything by id. */
export function lookupActions(raw: string): Lookup[] {
  const q = raw.trim();
  if (q.length < 3) return [];
  const find = (label: string): Lookup => ({ label, href: `/users?q=${encodeURIComponent(q)}` });
  if (q.includes("@")) return [find(`Find user ${q}`)];
  if (/^\+?[\d\s-]+$/.test(q) && q.replace(/\D/g, "").length >= 10) return [find(`Find user ${q}`)];
  if (/^[A-Za-z0-9_-]{15,40}$/.test(q) && /\d/.test(q)) {
    const id = encodeURIComponent(q);
    return [
      { label: `Open listing ${q}`, href: `/listings?id=${id}` },
      { label: `Open user ${q}`, href: `/users?uid=${id}` },
      { label: `Open property ${q}`, href: `/buildings/${id}` },
    ];
  }
  return [find(`Find user named ${q}`)];
}
