import { ArrowUpRight, BedDouble, Building2, UserRoundCheck, UsersRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { AdminOverview } from "@/types/api";
import { CardHead } from "@/components/admin/ui";
import { fmtCount } from "./format";

type Count = AdminOverview["people"]["users"];
type Stat = { href: string; label: string; value: Count; parts: [Count, string][]; icon: LucideIcon };

const sum = (a: Count, b: Count): Count => (a == null || b == null ? null : a + b);
const less = (a: Count, b: Count): Count => (a == null || b == null ? null : a - b);

/** "3 live, 2 posted this week", skipping any count that couldn't be taken. */
const line = (parts: [Count, string][]) =>
  parts.filter(([n]) => n != null).map(([n, text]) => `${fmtCount(n)} ${text}`).join(", ") || null;

/** The four all-time totals, each opening the page that lists them, with what's active now underneath. */
export function StatCards({ data }: { data: AdminOverview }) {
  const { listings, people, stays } = data;
  const stats: Stat[] = [
    { href: "/listings", label: "Listings", value: listings.total, parts: [[listings.live, "live"], [listings.posted7d, "posted this week"]], icon: Building2 },
    // Blocked owners were approved once, so they count towards the total.
    { href: "/owners", label: "Owners", value: sum(people.owners, people.blocked), parts: [[people.owners, "approved"], [people.blocked, "blocked"]], icon: UserRoundCheck },
    { href: "/tenants", label: "Stays", value: stays.total, parts: [[stays.current, "current"], [less(stays.total, stays.current), "moved out"]], icon: BedDouble },
    { href: "/users", label: "Accounts", value: people.users, parts: [[people.signedIn7d, "signed in this week"]], icon: UsersRound },
  ];
  return (
    <ul className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map(({ href, label, value, parts, icon: Icon }) => (
        <li key={href}>
          <Link
            href={href}
            className="group admin-card flex h-full flex-col rounded-2xl text-ink no-underline hover:border-blush-line hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <CardHead
              as="h3"
              icon={Icon}
              title={label}
              right={<ArrowUpRight className="size-4 text-muted-2 group-hover:text-brand" aria-hidden />}
            />
            <span className="block px-4 pt-3 pb-4">
              <span className="block text-[1.625rem] leading-tight font-bold tracking-tight tabular-nums">{fmtCount(value)}</span>
              {line(parts) && <span className="mt-0.5 block text-xs text-muted-2">{line(parts)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
