"use client";

import Link from "@/components/ui/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { UserRoundCheck } from "lucide-react";
import { CardHead, EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Pill, Segmented, field, useAdminGet, useNow, usePaged, useUrlParam } from "@/components/admin/ui";
import { planName } from "@/components/admin/team/labels";
import { dateIN } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminCappedList, AdminUserRow } from "@/types/api";

type Status = "approved" | "blocked" | "rejected";
const STATUSES = [["approved", "Approved"], ["blocked", "Blocked"], ["rejected", "Rejected"]] as const;
const EMPTY: Record<Status, string> = {
  approved: "No approved owners yet. Approve someone from Owner requests.",
  blocked: "No one is blocked.",
  rejected: "No one is waiting to ask again.",
};

/** Lowercase name, email and phone digits, so a filter matches however the number was typed. */
const haystack = (u: AdminUserRow) => `${u.name} ${u.email ?? ""} ${u.phone ?? ""} ${(u.phone ?? "").replace(/\D/g, "")}`.toLowerCase();

function OwnerCards({ rows, now }: { rows: AdminUserRow[]; now: number }) {
  return (
    <ul className="divide-y divide-ink/[0.07] md:hidden">
      {rows.map((u) => {
        const plan = u.plan && u.plan.activeUntil > now ? u.plan : null;
        const trial = u.trialEndsAt && u.trialEndsAt > now ? u.trialEndsAt : null;
        return (
          <li key={u.id}>
            <Link href={`/users?uid=${encodeURIComponent(u.id)}&from=owners`} className="block px-4 py-3 text-ink no-underline hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
              <span className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-bold">{u.name || "No name"}</span>
                {plan ? <Pill tone="blue">{planName(plan.tier)}</Pill> : <span className="text-xs text-muted-2">Free</span>}
              </span>
              <span className="block truncate text-xs text-muted-2">{[u.phone && formatPhone(u.phone), u.email].filter(Boolean).join(", ") || "No contact"}</span>
              {trial && <span className="block text-xs text-muted-2">Free premium until {dateIN(trial)}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function OwnerTable({ rows, now }: { rows: AdminUserRow[]; now: number }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead>
          <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
            <th scope="col" className="px-5 py-3 font-semibold">Owner</th>
            <th scope="col" className="px-3 py-3 font-semibold">Phone</th>
            <th scope="col" className="px-3 py-3 font-semibold">Plan</th>
            <th scope="col" className="px-5 py-3 font-semibold">Free premium</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/[0.07]">
          {rows.map((u) => {
            const plan = u.plan && u.plan.activeUntil > now ? u.plan : null;
            const trial = u.trialEndsAt && u.trialEndsAt > now ? u.trialEndsAt : null;
            return (
              <tr key={u.id} className="relative focus-within:bg-surface hover:bg-surface">
                <td className="px-5 py-3">
                  <Link
                    href={`/users?uid=${encodeURIComponent(u.id)}&from=owners`}
                    className="font-bold text-ink no-underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand"
                  >
                    {u.name || "No name"}
                  </Link>
                  <span className="block truncate text-xs text-muted-2">{u.email ?? "No email"}</span>
                </td>
                <td className="px-3 py-3 whitespace-nowrap">{u.phone ? formatPhone(u.phone) : <span className="text-muted-2">Not given</span>}</td>
                <td className="px-3 py-3">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {plan ? <Pill tone="blue">{planName(plan.tier)}</Pill> : <span className="text-muted-2">Free</span>}
                    {u.role === "admin" && <Pill tone="amber">Gets admin alerts</Pill>}
                  </span>
                  {plan && <span className="block text-xs text-muted-2">until {dateIN(plan.activeUntil)}</span>}
                </td>
                <td className="px-5 py-3 whitespace-nowrap">{trial ? `until ${dateIN(trial)}` : <span className="text-muted-2">{u.trialEndsAt ? "Ended" : "None"}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Owners() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const status = (STATUSES.find(([s]) => s === sp.get("status"))?.[0] ?? "approved") as Status;
  // In the address, so Back from an owner brings the same filtered list.
  const [filter, setFilter] = useUrlParam<string>("f", "");
  const { data, error, loading, reload } = useAdminGet<AdminCappedList<AdminUserRow>>(`/owners?status=${status}`);
  const now = useNow();
  const q = filter.trim().toLowerCase();
  const rows = (data?.items ?? []).filter((u) => !q || haystack(u).includes(q));
  const paged = usePaged(rows, `${status}|${q}`);

  return (
    <>
      <PageHeader title="Owners" description="Everyone who can list on EasyStay, and their plan." />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented label="Owner status" options={STATUSES} value={status} onChange={(s) => router.replace(s === "approved" ? path : `${path}?status=${s}`)} />
        <input
          type="search"
          aria-label="Filter by name, email or phone"
          placeholder="Filter by name, email or phone"
          className={`${field} w-full rounded-full px-4 sm:max-w-xs`}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      {error && !data ? (
        <ErrorCallout onRetry={() => void reload()}>Couldn’t load owners: {error}</ErrorCallout>
      ) : loading && !data ? (
        <ListSkeleton />
      ) : !data?.items.length ? (
        <EmptyState title="Nobody here">{EMPTY[status]}</EmptyState>
      ) : !rows.length ? (
        <EmptyState title="No match">No owner here matches “{filter.trim()}”. To look past this list, use All users.</EmptyState>
      ) : (
        <>
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead
              icon={UserRoundCheck}
              title={STATUSES.find(([s]) => s === status)?.[1] ?? "Owners"}
              right={<span className="shrink-0 text-xs text-muted-2 tabular-nums">{q ? `${rows.length} of ${data.items.length}` : `${data.items.length}${data.capped ? "+" : ""}`} shown</span>}
            />
            <OwnerCards rows={paged.rows} now={now} />
            <OwnerTable rows={paged.rows} now={now} />
            <Pager {...paged} />
          </section>
          {data.capped && <p className="mt-3 px-1 text-xs text-muted-2">Showing the first 200. Find anyone else by email or phone in All users.</p>}
        </>
      )}
    </>
  );
}

export default function Page() {
  return <Suspense><Owners /></Suspense>;
}
