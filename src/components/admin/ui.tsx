"use client";

import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { adminFetch } from "@/lib/client/admin-api";

export const Panel = ({ title, children, right }: { title?: string; children: React.ReactNode; right?: React.ReactNode }) => (
  <section className="mb-4 rounded-2xl border bg-white p-4">
    {(title || right) && (
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-extrabold">{title}</h2>
        {right}
      </div>
    )}
    {children}
  </section>
);

/** Page title, one line on what the page is for, and page-level actions on the right. */
export const PageHeader = ({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) => (
  <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div className="min-w-0">
      <h1 className="text-2xl font-extrabold text-balance">{title}</h1>
      {description && <p className="mt-0.5 max-w-[65ch] text-sm text-muted-2">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>
);

/** A labelled form control. The label wraps the control, so clicking it focuses the input. */
export const Field = ({ label, hint, children, className = "" }: { label: string; hint?: string; children: React.ReactNode; className?: string }) => (
  <label className={`block ${className}`}>
    <span className="mb-1 block text-xs font-bold text-ink">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-muted-2">{hint}</span>}
  </label>
);

/** A load failure: what happened, in the interface's voice. */
export const ErrorCallout = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="mb-4 rounded-xl bg-blush px-4 py-3 text-sm font-semibold text-brand-dark">{children}</p>
);

/** What an empty list means and what to do next. */
export const EmptyState = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <section className="rounded-2xl border border-dashed bg-white px-6 py-10 text-center">
    <h2 className="font-extrabold text-ink">{title}</h2>
    {children && <p className="mx-auto mt-1 max-w-[52ch] text-sm text-muted-2">{children}</p>}
  </section>
);

export const ListSkeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-busy className="space-y-4">
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}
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
      className="inline-flex max-w-full items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 align-middle font-mono text-xs text-muted-2 hover:bg-line-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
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
export function ConfirmButton({ children, confirmText, onConfirm, disabled }: { children: React.ReactNode; confirmText: string; onConfirm: () => void; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(t);
  }, [armed]);
  if (!armed) {
    return <Button size="sm" variant="destructive" disabled={disabled} onClick={() => setArmed(true)}>{children}</Button>;
  }
  return (
    <span className="inline-flex items-center gap-1">
      <Button size="sm" className="bg-destructive text-white hover:bg-destructive/90 hover:text-white" disabled={disabled} autoFocus onClick={() => { setArmed(false); onConfirm(); }}>
        {confirmText}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>
    </span>
  );
}

export const Pill = ({ children, tone = "gray" }: { children: React.ReactNode; tone?: "gray" | "red" | "green" | "amber" | "blue" }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
      { gray: "bg-pause-bg text-pause", red: "bg-blush-2 text-brand-dark", green: "bg-ok-bg text-ok", amber: "bg-warn-bg text-warn", blue: "bg-info-bg text-info" }[tone]
    }`}
  >
    {children}
  </span>
);

export const field = "h-10 w-full rounded-lg border border-input bg-white px-3 text-sm text-ink outline-none placeholder:text-muted-2/70 focus:border-primary focus:ring-2 focus:ring-primary/25";

/** Loads GET /api/admin<path> and exposes reload + error. */
export function useAdminGet<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!path);
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await adminFetch<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return { data, error, loading, reload: load };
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
