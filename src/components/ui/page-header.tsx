import { ChevronLeft } from "lucide-react";
import Link from "@/components/ui/link";
import type { ReactNode } from "react";

/** Back button + title + subtitle, as on the mobile sub-screens. */
export function PageHeader({
  back,
  title,
  subtitle,
  action,
}: {
  back?: string;
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      {back && (
        <Link
          href={back}
          aria-label="Back"
          className="flex size-11 shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-line text-ink hover:border-line-2 hover:text-ink"
        >
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="type-title">{title}</h1>
        {subtitle && <span className="mt-0.5 text-sm text-muted-foreground">{subtitle}</span>}
      </div>
      {action}
    </div>
  );
}
