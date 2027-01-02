"use client";

import { Check, ChevronLeft, ChevronRight, Copy, type LucideIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { adminFetch } from "@/lib/client/admin-api";
import { ADMIN_IDLE, ADMIN_LOADING, createAdminCache } from "@/lib/client/admin-cache";
import { firebaseAuth } from "@/lib/client/firebase";
import type { WhatsAppIcon } from "@/components/ui/whatsapp-icon";
import { SlideThumb } from "@/components/ui/slide-thumb";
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
  icon?: LucideIcon | typeof WhatsAppIcon;
  tint?: string;
  right?: React.ReactNode;
  as?: "h2" | "h3";
}) => (
  <div className="flex min-h-12 items-center gap-2 border-b border-ink/[0.07] px-4 py-2">
    {Icon && (
      <span
        className={`flex size-6 shrink-0 items-center justify-center rounded-md ${tint ? "" : "bg-blush text-brand"}`}
        style={tint ? { background: `${tint}1a`, color: tint } : undefined}
        aria-hidden
      >
        <Icon className="size-3.5" />
      </span>
    )}
    <Heading className="dash-heading min-w-0 flex-1 text-ink">{title}</Heading>
    {right}
  </div>
);

export const Panel = ({ title, icon, children, right }: { title?: React.ReactNode; icon?: LucideIcon | typeof WhatsAppIcon; children: React.ReactNode; right?: React.ReactNode }) => (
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
      <header className={`mb-8 flex flex-wrap items-end justify-between gap-4 md:hidden ${className}`}>
        <div className="min-w-0">
          <h1 className="text-[1.5rem] leading-tight font-extrabold tracking-tight text-balance">{title}</h1>
          {description && <p className="mt-2 max-w-[65ch] text-base text-muted-2">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {actions && <BarActions>{actions}</BarActions>}
    </>
  );
}

const FieldNoteCtx = createContext<{ id: string; invalid: boolean } | null>(null);
/**
 * Inside a Field that shows a hint or an error: the id of that text and whether it is an error, for
 * a control that is not a plain input (the Select) to put in its own aria-describedby / aria-invalid.
 */
export const useFieldNote = () => useContext(FieldNoteCtx);

type Describable = { "aria-describedby"?: string; "aria-invalid"?: React.AriaAttributes["aria-invalid"] };
const NATIVE_CONTROLS = new Set(["input", "select", "textarea"]);

/**
 * A labelled form control. The label wraps the control, so clicking it focuses the input.
 * `error`: what is wrong with this field, shown under it in place of the hint.
 * The hint or error sits outside the label, so it is the control's description and not part of its
 * name. A single input, select or textarea is tied to it here; a child that already says what
 * describes it, or anything else (several controls, a custom one), is left as the caller wrote it.
 */
export function Field({ label, hint, optional, error, children, className = "" }: { label: React.ReactNode; hint?: string; optional?: boolean; error?: string | null | false; children: React.ReactNode; className?: string }) {
  const noteId = useId();
  const invalid = !!error;
  const has = invalid || !!hint;
  const note = useMemo(() => (has ? { id: noteId, invalid } : null), [has, noteId, invalid]);
  let control = children;
  if (has && isValidElement<Describable>(children) && typeof children.type === "string" && NATIVE_CONTROLS.has(children.type) && children.props["aria-describedby"] === undefined) {
    control = cloneElement(children, { "aria-describedby": noteId, ...(invalid && children.props["aria-invalid"] === undefined ? { "aria-invalid": true } : {}) });
  }
  return (
    <div className={`block ${className}`}>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-ink">{label}{optional && <span className="font-medium text-muted-2"> (optional)</span>}</span>
        <FieldNoteCtx.Provider value={note}>{control}</FieldNoteCtx.Provider>
      </label>
      {error ? <span id={noteId} role="alert" className="mt-1 block text-xs font-semibold text-brand-dark">{error}</span> : hint && <span id={noteId} className="mt-1 block text-xs text-muted-2">{hint}</span>}
    </div>
  );
}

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
    <h2 className="dash-heading text-ink">{title}</h2>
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
      className="inline-flex max-w-full items-center gap-1 rounded-md bg-ink/[0.06] px-2 py-1 align-middle font-mono text-xs text-muted-2 hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
    >
      <span className="truncate">{id}</span>
      {copied ? <Check className="size-3 shrink-0 text-ok" aria-hidden /> : <Copy className="size-3 shrink-0" aria-hidden />}
      <span className="sr-only">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

/** After arming, the confirm takes no click for this long: a double-click is one decision, not two. */
const CONFIRM_GUARD_MS = 600;
/** A key held down repeats: it must not press whatever takes the focus next. */
const noKeyRepeat = (e: React.KeyboardEvent) => {
  if (e.repeat) e.preventDefault();
};

/**
 * A destructive action that takes two clicks: the first arms it, the second does it.
 * It disarms itself after five seconds, or on Cancel. The confirm appears where the first button
 * was, so it ignores clicks for a moment after arming (a double-click, Enter pressed twice), and
 * the keyboard lands on Cancel, not on it.
 */
export function ConfirmButton({ children, confirmText, onConfirm, disabled, size = "sm" }: { children: React.ReactNode; confirmText: string; onConfirm: () => void; disabled?: boolean; size?: "sm" | "xs" }) {
  const [armed, setArmed] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const wasArmed = useRef(false);
  const armedAt = useRef(0);
  const arm = () => {
    armedAt.current = performance.now();
    setArmed(true);
  };
  const confirm = () => {
    if (performance.now() - armedAt.current < CONFIRM_GUARD_MS) return;
    setArmed(false);
    onConfirm();
  };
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
          <Button size="xs" variant="neutral" className="text-destructive hover:border-destructive/40 hover:text-destructive" disabled={disabled} onKeyDown={noKeyRepeat} onClick={arm}>{children}</Button>
        ) : (
          <Button size={size} variant="destructive" disabled={disabled} onKeyDown={noKeyRepeat} onClick={arm}>{children}</Button>
        )
      ) : (
        <>
          <Button size={size} className="bg-destructive text-white hover:bg-destructive/90 hover:text-white" disabled={disabled} onKeyDown={noKeyRepeat} onClick={confirm}>
            {confirmText}
          </Button>
          <Button size={size} variant="ghost" autoFocus onKeyDown={noKeyRepeat} onClick={() => setArmed(false)}>Cancel</Button>
        </>
      )}
    </span>
  );
}

/** Violet is the site's tag family (globals.css --color-tag-*), kept for a role no other tone means. */
export const Pill = ({ children, tone = "gray" }: { children: React.ReactNode; tone?: "gray" | "red" | "green" | "amber" | "blue" | "violet" | "ink" }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${
      { gray: "bg-pause-bg text-pause", red: "bg-blush-2 text-brand-dark", green: "bg-ok-bg text-ok", amber: "bg-warn-bg text-warn", blue: "bg-info-bg text-info", violet: "bg-tag-bg text-tag-dark", ink: "bg-ink text-white" }[tone]
    }`}
  >
    {children}
  </span>
);

/**
 * Pill tabs on a glass track; a clear pill glides to the chosen one. `counts` adds a badge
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
  options: readonly (readonly [T, React.ReactNode])[];
  value: T;
  onChange: (v: T) => void;
  counts?: Partial<Record<T, number>>;
}) {
  return (
    <div role="group" aria-label={label} className="glass-track relative inline-flex max-w-full overflow-x-auto rounded-full p-1 [scrollbar-width:none]">
      <SlideThumb className="thumb" />
      {options.map(([v, text]) => {
        const on = v === value;
        const n = counts?.[v];
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(v)}
            className={`group relative z-[1] inline-flex shrink-0 items-center gap-2 rounded-full py-2 text-sm font-bold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
              n === undefined ? "px-3 sm:px-4" : "pr-2 pl-3 sm:pl-4"
            } ${on ? "thumb-on text-brand-dark" : "text-muted-2 hover:text-brand-dark"}`}
          >
            {text}
            {n !== undefined && (
              <span
                className={`inline-flex h-5 min-w-6 items-center justify-center rounded-full px-2 text-[11px] leading-none font-bold tabular-nums transition-colors ${
                  on
                    ? "bg-brand text-white"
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
 *
 * `keepPrevious` (on unless said otherwise): while a new path loads, the previous path's data stays
 * on screen. Right for a list whose filters changed; wrong for one record opened by its id, where it
 * would show the last record, and its buttons, under the new one's address: pass false there.
 *
 * `fresh`: for a form that edits what it loads. `data` stays null until an answer asked for after the
 * component mounted has arrived: a kept answer may be older than the last save, and a form that
 * started from it would write the old values back.
 *
 * `errorDetails`: what the server sent with a refusal (a `reason` such as "team_added"). Branch on
 * that, not on the words of `error`, which are for reading and may be reworded.
 */
export function useAdminGet<T>(path: string | null, { keepPrevious = true, fresh = false }: { keepPrevious?: boolean; fresh?: boolean } = {}) {
  const subscribe = useCallback((cb: () => void) => (path ? adminCache.subscribe(path, cb) : () => {}), [path]);
  const snap = useSyncExternalStore(
    subscribe,
    () => (path ? adminCache.snapshot<T>(path) : ADMIN_IDLE),
    () => (path ? ADMIN_LOADING : ADMIN_IDLE),
  );
  /** The path whose data is known to have been asked for after this component mounted. */
  const [freshPath, setFreshPath] = useState<string | null>(null);
  const refetch = useCallback(async () => {
    if (path && (await adminCache.refetch(path))) setFreshPath(path);
  }, [path]);
  useEffect(() => {
    wireAdminCache();
    if (!path) return;
    if (fresh) {
      void adminCache.refetch(path).then((ok) => {
        if (ok) setFreshPath(path);
      });
    } else void adminCache.revalidate(path);
  }, [path, fresh]);
  const revalidate = useCallback(() => (path ? adminCache.revalidate(path, { force: true }) : Promise.resolve()), [path]);
  const reload = fresh ? refetch : revalidate;

  // Keep the last data shown while another path loads (set during render, like usePaged, so nothing flashes).
  const [shown, setShown] = useState<T | null>(null);
  if (snap.data != null && snap.data !== shown) setShown(snap.data);
  const waiting = fresh && path !== null && freshPath !== path;
  const data = waiting ? null : snap.data ?? (keepPrevious && path && snap.loading && !snap.error ? shown : null);
  return { data, error: snap.error, errorDetails: snap.errorDetails, loading: snap.loading || (waiting && !snap.error), reload };
}

/** The time when the component first rendered: a pure stand-in for Date.now() during render. */
export function useNow() {
  const [now] = useState(() => Date.now());
  return now;
}

/** Fired on window after any admin action succeeds, so the sidebar's queue counts can refresh. */
export const ADMIN_CHANGED = "easystay-admin:changed";

/**
 * Says that something was just saved: every kept answer goes stale and the sidebar's counts refresh.
 * useAction does this itself; a save made without it (the listing form's backends) calls this.
 */
export const announceAdminChange = () => {
  window.dispatchEvent(new Event(ADMIN_CHANGED));
};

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
      announceAdminChange();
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
    <nav ref={ref} aria-label="Pages" className="flex flex-wrap items-center justify-between gap-4 border-t border-ink/[0.07] px-6 py-3">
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
 * Writes query values into the address ("" removes a key) without a navigation. Next keeps
 * useSearchParams in step with history.replaceState, and nothing is asked of the server.
 * It starts from the address as it is now, not from useSearchParams, which can be a keystroke behind.
 */
function replaceQuery(patch: Record<string, string>) {
  const { pathname, search, hash } = window.location;
  const next = new URLSearchParams(search);
  for (const [k, v] of Object.entries(patch)) {
    if (v === "") next.delete(k);
    else next.set(k, v);
  }
  const qs = next.toString();
  window.history.replaceState(null, "", `${pathname}${qs ? `?${qs}` : ""}${hash}`);
}

/**
 * A filter kept in the address (?key=value), so Back and a shared link bring the same view back.
 * `fallback` is the value that leaves the address clean.
 *
 * The value lives here and is copied to the address, not read back from it: a search box bound to
 * useSearchParams runs a render behind the keys, drops characters and moves the caret. The address
 * only sets the value when it changed some other way (Back, Forward, a link to this page).
 */
export function useUrlParam<T extends string = string>(key: string, fallback: T): [T, (v: T) => void] {
  const sp = useSearchParams();
  const fromUrl = (sp.get(key) as T | null) ?? fallback;
  const [value, setValue] = useState(fromUrl);
  useEffect(() => {
    // The router has caught up with some address. If it is not the one showing now, it is an older
    // write of ours still on its way: what was typed since stands.
    const actual = new URLSearchParams(window.location.search).get(key) ?? fallback;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is the outside system this value follows
    if (actual === fromUrl) setValue(fromUrl);
  }, [fromUrl, key, fallback]);
  const set = (v: T) => {
    setValue(v);
    replaceQuery({ [key]: v === fallback ? "" : v });
  };
  return [value, set];
}

const readQuery = <T extends Record<string, string>>(defaults: T, from: URLSearchParams) =>
  Object.fromEntries(Object.keys(defaults).map((k) => [k, from.get(k) ?? defaults[k]])) as T;

/**
 * Several filters kept in the address at once: `set` takes a patch, so two filters can change in
 * one go. `defaults` gives each key's value when it is absent; pass the same object every render.
 * Like useUrlParam, the values live here and the address follows.
 */
export function useUrlState<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>) => void] {
  const sp = useSearchParams();
  // What the router says the address holds, as one string an effect can watch.
  const fromUrl = JSON.stringify(readQuery(defaults, sp));
  const [values, setValues] = useState<T>(() => readQuery(defaults, sp));
  useEffect(() => {
    const actual = readQuery(defaults, new URLSearchParams(window.location.search));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is the outside system these values follow
    if (JSON.stringify(actual) === fromUrl) setValues((cur) => (JSON.stringify(cur) === fromUrl ? cur : actual));
  }, [fromUrl, defaults]);
  const set = (patch: Partial<T>) => {
    const entries = (Object.entries(patch) as [string, string | undefined][]).filter((e): e is [string, string] => e[1] !== undefined);
    setValues((cur) => ({ ...cur, ...Object.fromEntries(entries) }));
    replaceQuery(Object.fromEntries(entries.map(([k, v]) => [k, v === defaults[k] ? "" : v])));
  };
  return [values, set];
}
