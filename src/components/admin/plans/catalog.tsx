"use client";

import { useState } from "react";
import { ADMIN_CHANGED, field, useAdminGet } from "@/components/admin/ui";
import { AdminApiError, adminFetch } from "@/lib/client/admin-api";
import type { Errors } from "@/lib/domain/plan-catalog";
import type { AdminPlanCatalog } from "@/types/api";

/**
 * The plan catalog for the Plans and Plan features pages. Every change returns the stored catalog,
 * which replaces what is shown without reading it again.
 */
export function useCatalog() {
  const get = useAdminGet<AdminPlanCatalog>("/plans");
  const [latest, setLatest] = useState<AdminPlanCatalog | null>(null);
  const data = latest && (latest.updatedAt ?? 0) >= (get.data?.updatedAt ?? 0) ? latest : get.data;
  return {
    data,
    error: get.error,
    loading: get.loading,
    reload: () => {
      setLatest(null);
      void get.reload();
    },
    /** Sends one change; returns null when it worked, else the message and the problems by field. */
    send: async (method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<{ message: string; errors: Errors } | null> => {
      try {
        setLatest(await adminFetch<AdminPlanCatalog>(path, { method, body }));
        window.dispatchEvent(new Event(ADMIN_CHANGED));
        return null;
      } catch (e) {
        return { message: (e as Error).message, errors: (e instanceof AdminApiError && e.details) || {} };
      }
    },
  };
}

export type Catalog = ReturnType<typeof useCatalog>;

/** A whole-rupee amount with the ₹ inside the field, so labels stay short. */
export function Rupees({ value, placeholder, invalid, onChange, label }: { value: string; placeholder?: string; invalid: boolean; onChange: (v: string) => void; label?: string }) {
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-2" aria-hidden>₹</span>
      <input
        className={`${field} pl-7 tabular-nums`}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={value}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </span>
  );
}

export const FieldError = ({ children }: { children?: string }) => (children ? <p role="alert" className="mt-1 text-xs font-semibold text-brand-dark">{children}</p> : null);

/** A check row for lists of options (features on a plan, plans on a feature). */
export function CheckRow({ checked, onChange, children, hint }: { checked: boolean; onChange: (on: boolean) => void; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-surface">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0">
        <span className="block text-ink">{children}</span>
        {hint && <span className="block text-xs text-muted-2">{hint}</span>}
      </span>
    </label>
  );
}
