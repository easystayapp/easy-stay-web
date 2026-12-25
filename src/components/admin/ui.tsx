"use client";

import { Check, ChevronLeft, ChevronRight, Copy, type LucideIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { adminFetch } from "@/lib/client/admin-api";
import { ADMIN_IDLE, ADMIN_LOADING, createAdminCache } from "@/lib/client/admin-cache";
import { firebaseAuth } from "@/lib/client/firebase";
import { BarActions, useBarTitle } from "./shell/bar-title";

/**
 * The heading row every admin card shares: a small tinted icon, the title, and an
 * action on the right, over a hairline that separates it from the card's body.
 * `tint` is a hex colour for the icon chip; it defaults to the brand blush.
 */
export const CardHead = ({
  title,
  icon: Icon,
  tint,
  right,
  as: Heading = "h2",
}: {
  title: React.ReactNode;
  icon?: LucideIcon;
  tint?: string;
  right?: React.ReactNode;
  as?: "h2" | "h3";
}) => (
  <div className="flex min-h-12 items-center gap-2.5 border-b border-ink/[0.07] px-4 py-2">
    {Icon && (
      <span
        className={`flex size-6 shrink-0 items-center justify-center rounded-md ${tint ? "" : "bg-blush text-brand"}`}
        style={tint ? { background: `${tint}1a`, color: tint } : undefined}
        aria-hidden
      >
        <Icon className="size-3.5" />
      </span>
    )}
    <Heading className="min-w-0 flex-1 text-base font-medium text-ink">{title}</Heading>
    {right}
  </div>
);

export const Panel = ({ title, icon, children, right }: { title?: React.ReactNode; icon?: LucideIcon; children: React.ReactNode; right?: React.ReactNode }) => (
  <section className="admin-card mb-4 rounded-2xl">
    {(title || right) && <CardHead title={title} icon={icon} right={right} />}
    <div className="p-4">{children}</div>
  </section>
);

/**
 * Page title, what the page is for, and page-level actions. On wider screens all of it goes in the top
 * bar (useBarTitle, BarActions) so the page starts with its content; phones keep it here.
 */
export function PageHeader({
  title,
  description,
  actions,
  className = "",
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  useBarTitle(title, description);
  return (
    <>
      <header className={`mb-7 flex flex-wrap items-end justify-between gap-3 md:hidden ${className}`}>
        <div className="min-w-0">
          <h1 className="text-[1.5rem] leading-tight font-bold tracking-tight text-balance">{title}</h1>
          {description && <p className="mt-1.5 max-w-[65ch] text-base text-muted-2">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {actions && <BarActions>{actions}</BarActions>}
    </>
  );
}

/**
 * A labelled form control. The label wraps the control, so clicking it focuses the input.
 * `error`: what is wrong with this field, shown under it in place of the hint.
 */
export const Field = ({ label, hint, optional, error, children, className = "" }: { label: string; hint?: string; optional?: boolean; error?: string | null | false; children: React.ReactNode; className?: string }) => (
  <label className={`block ${className}`}>
    <span className="mb-1 block text-xs font-bold text-ink">{label}{optional && <span className="font-medium text-muted-2"> (optional)</span>}</span>
    {children}
    {error ? <span role="alert" className="mt-1 block text-xs font-semibold text-brand-dark">{error}</span> : hint && <span className="mt-1 block text-xs text-muted-2">{hint}</span>}
  </label>
);

/** A load failure: what happened, in the interface's voice. */
export const ErrorCallout = ({ children, onRetry }: { children: React.ReactNode; onRetry?: () => void }) => (
  <p role="alert" className="mb-4 rounded-2xl border border-blush-line/70 bg-blush/80 px-4 py-3 text-sm font-semibold text-brand-dark backdrop-blur-md">
    {children}
    {onRetry && (
      <button type="button" onClick={onRetry} className="ml-2 font-bold underline underline-offset-2">
        Try again
      </button>
    )}
  </p>
);

/**
 * What just happened, said at the top of a list whose row has gone with the action (a request
 * approved, a record deleted): the row's own note leaves the screen with it.
 */
export const Flash = ({ children }: { children?: React.ReactNode }) =>
  children ? (
    <p role="status" className="mb-4 rounded-2xl border border-ok/20 bg-ok-bg px-4 py-3 text-sm font-semibold text-ok">
      {children}
    </p>
  ) : null;

/** Something the team should know that is not a failure (a standing gap, a limit). Not announced as an alert. */
export const Notice = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-4 rounded-2xl border border-warn/25 bg-warn-bg px-4 py-3 text-sm font-semibold text-warn">{children}</p>
);

/** What an empty list means and what to do next. */
export const EmptyState = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <section className="admin-card rounded-2xl px-6 py-12 text-center">
    <h2 className="font-bold text-ink">{title}</h2>
    {children && <p className="mx-auto mt-1 max-w-[52ch] text-sm text-muted-2">{children}</p>}
  </section>
);

export const ListSkeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-busy className="space-y-4">
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-36 rounded-2xl bg-surface" />)}
  </div>
);

/** An id (uid, listing id) in mono, copied to the clipboard on click. */
export function CopyId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(id).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={copy}
      title={copied ? "Copied" : "Copy id"}
      className="inline-flex max-w-full items-center gap-1 rounded-md bg-ink/[0.06] px-1.5 py-0.5 align-middle font-mono text-xs text-muted-2 hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
    >
      <span className="truncate">{id}</span>
      {copied ? <Check className="size-3 shrink-0 text-ok" aria-hidden /> : <Copy className="size-3 shrink-0" aria-hidden />}
      <span className="sr-only">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

/**
 * A destructive action that takes two clicks: the first arms it, the second does it.
 * It disarms itself after five seconds, or on Cancel.
 */
export function ConfirmButton({ children, confirmText, onConfirm, disabled, size = "sm" }: { children: React.ReactNode; confirmText: string; onConfirm: () => void; disabled?: boolean; size?: "sm" | "xs" }) {
  const [armed, setArmed] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const wasArmed = useRef(false);
  useEffect(() => {
    // Disarming swaps the buttons: put the keyboard back on the one that is left, not on <body>.
    if (!armed && wasArmed.current && document.activeElement === document.body) wrap.current?.querySelector("button")?.focus();
    wasArmed.current = armed;
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <span ref={wrap} className="inline-flex items-center gap-1">
      {!armed ? (
        // In a table row the delete sits beside the row's main action, which is tinted: keep it an outline so the two don't read alike.
        size === "xs" ? (
          <Button size="xs" variant="neutral" className="text-destructive hover:border-destructive/40 hover:text-destructive" disabled={disabled} onClick={() => setArmed(true)}>{children}</Button>
        ) : (
          <Button size={size} variant="destructive" disabled={disabled} onClick={() => setArmed(true)}>{children}</Button>
        )
      ) : (
        <>
          <Button size={size} className="bg-destructive text-white hover:bg-destructive/90 hover:text-white" disabled={disabled} autoFocus onClick={() => { setArmed(false); onConfirm(); }}>
            {confirmText}
          </Button>
          <Button size={size} variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>
        </>
      )}
    </span>
  );
}

/** Violet is the site's tag family (globals.css --color-tag-*), kept for a role no other tone means. */
export const Pill = ({ children, tone = "gray" }: { children: React.ReactNode; tone?: "gray" | "red" | "green" | "amber" | "blue" | "violet" | "ink" }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
      { gray: "bg-pause-bg text-pause", red: "bg-blush-2 text-brand-dark", green: "bg-ok-bg text-ok", amber: "bg-warn-bg text-warn", blue: "bg-info-bg text-info", violet: "bg-tag-bg text-tag-dark", ink: "bg-ink text-white" }[tone]
    }`}
  >
    {children}
  </span>
);

/**
 * Pill tabs on a admin-card track; the chosen one is a brand pill. `counts` adds a badge
 * beside each label (a count of 0 still shows, so an empty tab reads as empty).
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  counts,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
  counts?: Partial<Record<T, number>>;
}) {
  return (
    <div role="group" aria-label={label} className="admin-card inline-flex max-w-full overflow-x-auto rounded-full p-1">
      {options.map(([v, text]) => {
        const on = v === value;
        const n = counts?.[v];
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(v)}
            className={`group inline-flex shrink-0 items-center gap-2 rounded-full py-1.5 text-sm font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
              n === undefined ? "px-4" : "pr-1.5 pl-4"
            } ${on ? "bg-brand text-white shadow-[0_6px_14px_-8px_rgb(214_40_67/0.7)]" : "text-muted-2 hover:bg-blush hover:text-brand-dark"}`}
          >
            {text}
            {n !== undefined && (
              <span
                className={`inline-flex h-5 min-w-6 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-bold tabular-nums transition-colors ${
                  on
                    ? "bg-white text-brand shadow-[0_1px_2px_rgb(0_0_0/0.12)]"
                    : n === 0
                      ? "bg-ink/[0.05] text-muted-2/70"
                      : "bg-blush text-brand-dark ring-1 ring-brand/10 ring-inset group-hover:bg-white"
                }`}
              >
                {n.toLocaleString("en-IN")}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const field = "admin-field h-10 w-full rounded-xl px-3 text-sm text-ink outline-none transition-shadow placeholder:text-muted-2/70 focus:border-coral/60 focus:bg-white focus:ring-4 focus:ring-coral/15 aria-invalid:border-destructive";

/** The console's GET cache (src/lib/client/admin-cache.ts), shared by every useAdminGet. */
const adminCache = createAdminCache((path) => adminFetch(path));
let adminCacheWired = false;

/** Once per tab: an action marks every kept answer stale, and another account signing in empties the cache. */
function wireAdminCache() {
  if (adminCacheWired || typeof window === "undefined") return;
  adminCacheWired = true;
  window.addEventListener(ADMIN_CHANGED, () => adminCache.markAllStale());
  try {
    let uid: string | null | undefined;
    firebaseAuth().onAuthStateChanged((u) => {
      const next = u?.uid ?? null;
      if (uid !== undefined && next !== uid) adminCache.clear();
      uid = next;
    });
  } catch {
    // Firebase isn't configured: adminFetch fails anyway, and there is nothing to keep apart.
  }
}

/**
 * Loads GET /api/admin<path> and exposes reload + error. Answers are kept in memory for the tab:
 * a page opened again shows its last data at once while it is fetched again in the background, two
 * components asking for one path share one request, and `reload` (after an action) always fetches.
 * While a new path loads, the previous path's data stays on screen, as it always has.
 */
export function useAdminGet<T>(path: string | null) {
  const subscribe = useCallback((cb: () => void) => (path ? adminCache.subscribe(path, cb) : () => {}), [path]);
  const snap = useSyncExternalStore(
    subscribe,
    () => (path ? adminCache.snapshot<T>(path) : ADMIN_IDLE),
    () => (path ? ADMIN_LOADING : ADMIN_IDLE),
  );
  useEffect(() => {
    wireAdminCache();
    if (path) void adminCache.revalidate(path);
  }, [path]);
  const reload = useCallback(() => (path ? adminCache.revalidate(path, { force: true }) : Promise.resolve()), [path]);

  // Keep the last data shown while another path loads (set during render, like usePaged, so nothing flashes).
  const [shown, setShown] = useState<T | null>(null);
  if (snap.data != null && snap.data !== shown) setShown(snap.data);
  const data = snap.data ?? (path && snap.loading && !snap.error ? shown : null);
  return { data, error: snap.error, loading: snap.loading, reload };
}

/** The time when the component first rendered: a pure stand-in for Date.now() during render. */
export function useNow() {
  const [now] = useState(() => Date.now());
  return now;
}

/** Fired on window after any admin action succeeds, so the sidebar's queue counts can refresh. */
export const ADMIN_CHANGED = "easystay-admin:changed";

/** Runs a mutation with busy + error state. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, okMsg = "Done.") => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
      setDone(okMsg);
      window.dispatchEvent(new Event(ADMIN_CHANGED));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

export const Note = ({ error, done }: { error?: string | null; done?: string | null }) =>
  error ? <p role="alert" className="mt-2 text-sm font-semibold text-brand-dark">{error}</p> : done ? <p role="status" className="mt-2 text-sm font-semibold text-ok">{done}</p> : null;

/* ------------------------------------------------------------- pagination */

/** Rows per page in every admin table. */
export const PAGE_SIZE = 50;

/**
 * One page of `rows`. The page goes back to 1 whenever `resetKey` changes (pass the
 * filters, so a new filter starts at the top) and is clamped when the list shrinks.
 */
export function usePaged<T>(rows: readonly T[], resetKey = "", size = PAGE_SIZE) {
  const [at, setAt] = useState({ key: resetKey, page: 1 });
  // Reset during render, not in an effect, so a filtered list never flashes an empty page.
  if (at.key !== resetKey) setAt({ key: resetKey, page: 1 });
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(at.key === resetKey ? at.page : 1, pages);
  return {
    page,
    pages,
    size,
    total: rows.length,
    rows: rows.slice((page - 1) * size, page * size),
    setPage: (p: number) => setAt({ key: resetKey, page: p }),
  };
}

/** The footer of a paged table: "51–100 of 312", and Previous / Next. Hidden when everything fits on one page. */
export function Pager({ page, pages, size, total, setPage }: { page: number; pages: number; size: number; total: number; setPage: (p: number) => void }) {
  const ref = useRef<HTMLElement>(null);
  if (pages <= 1) return null;
  const go = (p: number) => {
    setPage(p);
    // Keep the top of the table in view: the rows above the footer just changed.
    const card = ref.current?.closest("section") ?? ref.current;
    if (card && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: "start" });
  };
  const from = (page - 1) * size + 1;
  return (
    <nav ref={ref} aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.07] px-5 py-3">
      <span className="text-xs text-muted-2 tabular-nums">
        {from.toLocaleString("en-IN")}–{Math.min(total, page * size).toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      </span>
      <span className="flex items-center gap-2">
        <Button size="sm" variant="neutral" disabled={page <= 1} onClick={() => go(page - 1)}>
          <ChevronLeft aria-hidden />
          Previous
        </Button>
        <span className="text-xs text-muted-2 tabular-nums" aria-live="polite">Page {page} of {pages}</span>
        <Button size="sm" variant="neutral" disabled={page >= pages} onClick={() => go(page + 1)}>
          Next
          <ChevronRight aria-hidden />
        </Button>
      </span>
    </nav>
  );
}

/**
 * A filter kept in the address (?key=value), so Back and a shared link bring the same view back.
 * `fallback` is the value that leaves the address clean.
 */
export function useUrlParam<T extends string = string>(key: string, fallback: T): [T, (v: T) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const value = (sp.get(key) as T | null) ?? fallback;
  const set = (v: T) => {
    const next = new URLSearchParams(sp);
    if (v === fallback || v === "") next.delete(key);
    else next.set(key, v);
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  return [value, set];
}

/**
 * Several filters kept in the address at once: `set` takes a patch, so two filters can change in
 * one go. `defaults` gives each key's value when it is absent; pass the same object every render.
 */
export function useUrlState<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>) => void] {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const values = Object.fromEntries(Object.keys(defaults).map((k) => [k, sp.get(k) ?? defaults[k]])) as T;
  const set = (patch: Partial<T>) => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch) as [string, string][]) {
      if (v === defaults[k] || v === "") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  return [values, set];
}
