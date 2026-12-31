"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useStay } from "@/components/stay/stay-provider";
import { useAuth } from "@/hooks/use-auth";
import { Avatar } from "@/components/ui/primitives";
import { cx } from "@/lib/client/cx";
import { siteRole, siteRoleLabel } from "@/lib/stay/caretaker";
import type { Me } from "@/types/api";

export const PROFILE_TABS = ["details", "saved", "ratings"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
export const tabHref = (t: ProfileTab) => (t === "details" ? "/profile" : `/profile?tab=${t}`);

/**
 * Where each part of an owner's profile lives in the Manage dashboard. The site's profile is for
 * people finding a place; an owner who opens it (an old link or bookmark) is sent on.
 */
export function dashboardProfileHref(tab: string | null): string {
  const moved: Record<string, string> = {
    "owner-settings": "/manage/settings",
    listings: "/manage/listings",
    notifications: "/manage/notifications",
    saved: "/manage/profile/saved",
    ratings: "/manage/profile/ratings",
  };
  return (tab && moved[tab]) || "/manage/profile";
}

/** W7 · account side navigation (desktop); every section opens inside this page. */
export function ProfileShell({ me, active, children }: { me: Me; active: ProfileTab; children: ReactNode }) {
  const router = useRouter();
  const { signOut } = useAuth();
  const { living: lives, loading, caretaking } = useStay();
  // Unknown until the stay has loaded: offer nothing rather than flash the owner's links to a tenant.
  const living = lives || loading;
  const role = siteRole({ ownerStatus: me.ownerStatus, ownerToolsOn: me.ownerToolsOn, caretaker: caretaking, living: lives });
  const links: { tab: ProfileTab | null; href: string; label: string }[] = [
    { tab: "details", href: tabHref("details"), label: "Personal details" },
    { tab: null, href: "/my-stay", label: "My Stay" },
    // Someone who looks after a place for its owner manages it there (paused places show there too).
    ...(caretaking !== "none" ? [{ tab: null, href: "/manage", label: "Manage properties" }] : []),
    // Someone living in a place as a tenant isn't asked to list a property or to look after one.
    ...(living
      ? []
      : [
          { tab: null, href: "/owner/setup", label: "Own a property?" },
          // Where an invite to look after a place is accepted.
          ...(caretaking === "none" ? [{ tab: null, href: "/manage", label: "Caretaker of a place?" }] : []),
        ]),
    { tab: "saved", href: tabHref("saved"), label: "Saved properties" },
    { tab: null, href: "/profile/alerts", label: "New-place alerts" },
    { tab: "ratings", href: tabHref("ratings"), label: "My ratings" },
    { tab: null, href: "/profile/reports", label: "Reports & grievances" },
  ];
  return (
    <div className="container-page grid gap-8 py-6 md:grid-cols-[260px_1fr] md:py-10">
      <nav aria-label="Account" className="hidden self-start rounded-[22px] border border-line p-4 md:sticky md:top-24 md:block">
        <div className="mb-4 flex items-center gap-3 border-b border-line pb-4">
          <Avatar name={me.displayName || "E"} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[15px] font-extrabold">{me.displayName || "Your account"}</span>
            <span className="text-[11px] font-extrabold tracking-[0.06em] text-muted-foreground">{siteRoleLabel(role, caretaking)}</span>
          </div>
        </div>
        <ul className="flex flex-col gap-1">
          {links.map((l) => (
            <li key={l.label}>
              <Link
                href={l.href}
                scroll={false}
                aria-current={l.tab === active ? "page" : undefined}
                className={cx(
                  "block rounded-xl px-3 py-2.5 text-sm font-semibold",
                  l.tab === active ? "bg-blush font-bold text-brand-dark" : "text-ink hover:bg-surface hover:text-ink",
                )}
              >
                {l.label}
              </Link>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                router.push("/welcome");
              }}
              className="w-full rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-brand-dark hover:bg-blush"
            >
              Log out
            </button>
          </li>
        </ul>
      </nav>
      <section className="min-w-0">{children}</section>
    </div>
  );
}
