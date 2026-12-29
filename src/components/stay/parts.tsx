import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/client/cx";
import { RENT_STATE_LABEL, type TenantRent } from "@/lib/stay/stay";

/** A bordered card of My Stay. */
export function Panel({ children, className, tone = "plain" }: { children: ReactNode; className?: string; tone?: "plain" | "soft" | "blush" }) {
  return (
    <div className={cx("rounded-[20px] p-[18px]", tone === "plain" && "border border-line bg-white", tone === "soft" && "bg-surface-2", tone === "blush" && "bg-blush", className)}>{children}</div>
  );
}

/**
 * Something to know that is not a problem: "Linked", or a change kept on this device until the
 * connection is back. Announced politely, and not in the red of an error.
 */
export function InfoNote({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="status" className={cx("flex items-start gap-2 rounded-xl bg-info-bg px-3.5 py-3 text-[13px] font-semibold text-info", className)}>
      <Info aria-hidden className="mt-px size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function SectionTitle({ children, id, action }: { children: ReactNode; id?: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id={id} className="scroll-mt-28 text-base font-extrabold">
        {children}
      </h2>
      {action}
    </div>
  );
}

/** "Rent ……… ₹7,500 / month". */
export function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-bold">{value}</span>
    </div>
  );
}

const STATE_STYLE: Record<TenantRent, string> = {
  paid: "bg-ok-bg text-ok",
  sent: "bg-info-bg text-info",
  notReceived: "bg-blush-2 text-brand-dark",
  due: "bg-warn-bg text-warn",
};

/** Paid · Waiting for owner · Not received · Due. */
export function RentStatePill({ state, className }: { state: TenantRent; className?: string }) {
  return <span className={cx("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold", STATE_STYLE[state], className)}>{RENT_STATE_LABEL[state]}</span>;
}

/** "12 Dec 2026". */
export const dateLabel = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** 1 → "1st", 22 → "22nd". */
export function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}
