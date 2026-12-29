import {
  BedDouble, BadgeIndianRupee, CalendarClock, Building, Building2, CreditCard, DoorOpen, Flag, House, HousePlus, MapPinned, NotebookPen, QrCode, ShieldUser, IndianRupee, LayoutDashboard, ListChecks, Scale, ScrollText, ShieldCheck, Star, UserPlus, UserRoundCheck, UsersRound, type LucideIcon,
} from "lucide-react";
import type { AdminAttention } from "@/types/api";

/** `keywords`: other words the team might type in search to find the page (what it holds, not its name). */
export type NavItem = { href: string; label: string; icon: LucideIcon; keywords?: string[]; };

/** Sidebar sections, by what the team works on. The first has no heading: it's the home page. */
export const SECTIONS: { title?: string; items: NavItem[] }[] = [
  { items: [{ href: "/", label: "Overview", icon: LayoutDashboard }] },
  {
    title: "Owners",
    items: [
      { href: "/owners", label: "Owners", icon: UserRoundCheck, keywords: ["landlord", "block owner", "premium"] },
      { href: "/owner-requests", label: "Owner requests", icon: UserPlus, keywords: ["approve", "reject", "new owner"] },
      { href: "/verifications", label: "Verification queue", icon: ShieldCheck, keywords: ["kyc", "aadhaar", "pan", "noc", "documents"] },
    ],
  },
  {
    title: "Properties",
    items: [
      { href: "/field", label: "Add properties", icon: HousePlus, keywords: ["field team", "register", "add owner", "to-let board", "qr", "handover", "claim link"] },
      { href: "/qr", label: "QR codes", icon: QrCode, keywords: ["generate qr", "sticker", "scan", "assign", "to-let board"] },
      { href: "/listings", label: "Listings", icon: Building2, keywords: ["feature", "pause", "block listing", "verified"] },
      { href: "/buildings", label: "PGs & buildings", icon: Building, keywords: ["property", "rooms", "beds", "floors", "hostel"] },
    ],
  },
  {
    title: "Tenants & visits",
    items: [
      { href: "/tenants", label: "Current stays", icon: BedDouble, keywords: ["tenants", "rent due"] },
      { href: "/tenants/moved-out", label: "Moved out", icon: DoorOpen },
      { href: "/visits", label: "Visit requests", icon: CalendarClock, keywords: ["bookings", "appointments"] },
    ],
  },
  {
    title: "Safety",
    items: [
      { href: "/reports", label: "Reported listings", icon: Flag },
      { href: "/cases", label: "Grievances & takedowns", icon: Scale, keywords: ["complaints", "cases"] },
      { href: "/reviews", label: "Ratings & reviews", icon: Star, keywords: ["stars", "feedback"] },
    ],
  },
  {
    title: "Plans & money",
    items: [
      { href: "/plan-requests", label: "Plan requests", icon: CreditCard },
      { href: "/revenue", label: "Payments & revenue", icon: IndianRupee, keywords: ["money", "ledger", "utr", "renewals"] },
      { href: "/plans", label: "Plans", icon: BadgeIndianRupee, keywords: ["pricing", "premium", "pro"] },
      { href: "/plan-features", label: "Plan features", icon: ListChecks },
    ],
  },
  {
    title: "Website",
    items: [
      { href: "/cities", label: "Cities & localities", icon: MapPinned, keywords: ["areas", "locations"] },
      { href: "/home-page", label: "Home page", icon: House, keywords: ["faq", "questions", "steps", "budgets", "shortcuts", "welcome"] },
      { href: "/content", label: "Site pages & messages", icon: NotebookPen, keywords: ["help", "about", "terms", "privacy", "legal", "whatsapp", "greeting"] },
    ],
  },
  {
    title: "People & access",
    items: [
      { href: "/users", label: "All users", icon: UsersRound, keywords: ["accounts", "ban", "seekers"] },
      { href: "/team", label: "Admin team", icon: ShieldUser, keywords: ["admins", "super admin", "access"] },
      { href: "/audit", label: "Audit log", icon: ScrollText, keywords: ["history", "changes"] },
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

/** Where signing in goes back to: a page of this console, never another site. */
export const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) && !next.startsWith("/login") ? next : "/");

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

/** A look-up's value in the palette: how `paletteScore` tells it from a page. */
export const lookupValue = (href: string) => `lookup ${href}`;

/**
 * The palette's score for a row (cmdk hides a row that scores 0, and lists groups by their best
 * score). A look-up is built from what was typed, so it always matches, but below any page that
 * does: typing "faq" or "payments" opens that page on Enter, not a user search.
 */
export const paletteScore = (value: string, pageScore: () => number) => (value.startsWith("lookup ") ? 1e-6 : pageScore());
