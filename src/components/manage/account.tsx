"use client";

import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ErrorCallout, PageHeader } from "@/components/admin/ui";
import { SlideThumb } from "@/components/ui/slide-thumb";
import { errorMessage } from "@/lib/client/api";
import { useBarTitle } from "./manage-shell";
import { Loading } from "./ui";

/**
 * A dashboard page about the signed-in person (profile, settings, listings on the marketplace)
 * rather than their rooms and tenants, so it doesn't wait for the properties to load.
 */
export function AccountScreen({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  useBarTitle(title, description);
  return (
    <>
      <PageHeader className="md:hidden" title={title} description={description} />
      {children}
    </>
  );
}

/** Address, name, and the short name that lets all four share one row on a phone. */
const TABS = [
  ["/manage/profile", "Your details", "Details"],
  ["/manage/profile/saved", "Saved properties", "Saved"],
  ["/manage/profile/ratings", "My ratings", "Ratings"],
  ["/manage/profile/reports", "Reports & grievances", "Reports"],
] as const;

/** The parts of the profile, as tabs that are links: each has its own address. */
export function ProfileTabs() {
  const path = usePathname();
  return (
    <nav aria-label="Profile" className="glass-track relative mb-4 flex gap-1 rounded-full p-1 sm:inline-flex sm:max-w-full sm:gap-0 sm:overflow-x-auto">
      <SlideThumb className="thumb" remember="manage-profile" />
      {TABS.map(([href, label, short]) => {
        const on = path === href;
        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={on ? "page" : undefined}
            className={`relative z-[1] min-w-0 flex-1 rounded-full px-1 py-2.5 text-center text-[13px] sm:flex-none sm:px-4 sm:py-1 sm:text-sm font-bold whitespace-nowrap no-underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
              on ? "thumb-on text-brand-dark hover:text-brand-dark" : "text-muted-2 hover:text-brand-dark"
            }`}
          >
            <span className="sm:hidden">{short}</span>
            <span className="max-sm:hidden">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** A row that opens another page: an icon, what it is, one line about it, and a count if any. */
export function LinkRow({ href, icon: Icon, label, hint, count }: { href: string; icon: LucideIcon; label: string; hint?: string; count?: number }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-4 px-6 py-3 text-ink no-underline hover:bg-white/60 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blush text-brand" aria-hidden>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-bold">{label}</span>
          {hint && <span className="block text-muted-2">{hint}</span>}
        </span>
        {count ? <span className="rounded-full bg-ink/10 px-2 py-1 text-[11px] font-bold tabular-nums">{count}</span> : null}
        <ChevronRight className="size-4 shrink-0 text-muted-2" aria-hidden />
      </Link>
    </li>
  );
}

/**
 * Something read once from the EasyStay API, with a way to read it again after a change.
 * `load` must be the same function on every render (a module-level one, or from useCallback).
 */
export function useLoaded<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(
    () =>
      load().then(
        (d) => {
          setData(d);
          setError(null);
        },
        (e: unknown) => setError(errorMessage(e)),
      ),
    [load],
  );
  useEffect(() => void reload(), [reload]);
  return { data, error, reload };
}

/** What a loaded list shows before it has arrived: the error, or the loading cards. Null once loaded. */
export function LoadNote({ loaded, what }: { loaded: { data: unknown; error: string | null; reload?: () => unknown }; what: string }) {
  // Pass the whole of useLoaded's result and the error offers "Try again".
  const retry = loaded.reload;
  if (loaded.error && loaded.data === null) return <ErrorCallout onRetry={retry ? () => void retry() : undefined}>Couldn’t load {what}: {loaded.error}</ErrorCallout>;
  if (loaded.data === null) return <Loading />;
  return null;
}
