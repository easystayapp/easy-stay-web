import { ArrowUpRight, BedDouble, Building2, UserRoundCheck, UsersRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { AdminOverview } from "@/types/api";
import { fmtCount } from "./format";

type Count = AdminOverview["people"]["users"];
type Stat = { href: string; label: string; value: Count; sub: [Count, string]; icon: LucideIcon };

/** The four headline numbers, each opening the page that lists them. */
export function StatCards({ data }: { data: AdminOverview }) {
  const stats: Stat[] = [
    { href: "/listings", label: "Live listings", value: data.listings.live, sub: [data.listings.posted7d, "posted this week"], icon: Building2 },
    { href: "/owners", label: "Approved owners", value: data.people.owners, sub: [data.people.blocked, "blocked"], icon: UserRoundCheck },
    { href: "/tenants", label: "Current stays", value: data.stays.current, sub: [data.stays.linked, "tenants on the app"], icon: BedDouble },
    { href: "/users", label: "Accounts", value: data.people.users, sub: [data.people.signedIn7d, "signed in this week"], icon: UsersRound },
  ];
  return (
    <ul className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {stats.map(({ href, label, value, sub, icon: Icon }) => (
        <li key={href}>
          <Link
            href={href}
            className="group glass flex h-full flex-col rounded-3xl p-4 text-ink no-underline hover:bg-white/75 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <span className="flex items-start justify-between">
              <span className="flex size-11 items-center justify-center rounded-full bg-blush text-brand ring-1 ring-coral/15" aria-hidden>
                <Icon className="size-5" />
              </span>
              <span className="flex size-8 items-center justify-center rounded-full bg-white/70 text-muted-2 group-hover:bg-ink group-hover:text-white" aria-hidden>
                <ArrowUpRight className="size-4" />
              </span>
            </span>
            <span className="mt-4 block text-sm font-semibold text-muted-2">{label}</span>
            <span className="block text-[2rem] leading-tight font-extrabold tracking-tight tabular-nums">{fmtCount(value)}</span>
            {sub[0] != null && <span className="block text-xs text-muted-2">{fmtCount(sub[0])} {sub[1]}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}
