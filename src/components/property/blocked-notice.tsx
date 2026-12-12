import { ShieldAlert } from "lucide-react";

/** Shown to the owner of a listing EasyStay blocked. Seekers never see the listing. */
export function BlockedNotice({ reason, className = "" }: { reason: string | null; className?: string }) {
  if (!reason) return null;
  return (
    <p
      role="status"
      className={`flex items-start gap-2 rounded-[14px] border border-blush-line bg-blush px-3 py-2.5 text-[13px] font-semibold text-brand-dark ${className}`}
    >
      <ShieldAlert aria-hidden className="mt-px size-4 shrink-0" />
      <span>Blocked by EasyStay: {reason}</span>
    </p>
  );
}
