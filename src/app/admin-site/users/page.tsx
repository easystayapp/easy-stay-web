"use client";

import { ArrowLeft, Building2, CreditCard, KeyRound, MapPin, Phone, Search, UserRound, UserRoundPlus, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  CardHead,
  ConfirmButton,
  CopyId,
  EmptyState,
  ErrorCallout,
  Field,
  ListSkeleton,
  Note,
  PageHeader,
  Panel,
  Pill,
  field,
  useAction,
  useAdminGet,
  useNow,
} from "@/components/admin/ui";
import { PlanDates } from "@/components/admin/team/plan-dates";
import { ActivatePlan } from "@/components/admin/team/activate-plan";
import { BlockListing } from "@/components/admin/team/block-listing";
import { LISTING_STATUS, listingStatusTone, planName, planText, roleLabel, roleTone } from "@/components/admin/team/labels";
import { OwnerRequestActions } from "@/components/admin/team/owner-request-actions";
import { adminFetch, dateIN, istDayStart, rupees, toDateInput } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminUserDetail, AdminUserRow } from "@/types/api";

/* ------------------------------------------------------------------ access */

function Access({ u, reload }: { u: AdminUserDetail["user"]; reload: () => void }) {
  const role = useAction();
  const ban = useAction();
  const [banReason, setBanReason] = useState("");
  const setRole = (r: string) =>
    role.run(
      async () => {
        await adminFetch(`/users/${encodeURIComponent(u.id)}/role`, { method: "POST", body: { role: r } });
        reload();
      },
      r === "blocked" ? "Blocked. Owner tools are off now." : r === "owner" ? "Unblocked as an owner." : "Unblocked. They need to be verified again.",
    );
  const setBan = (banned: boolean) =>
    ban.run(
      async () => {
        await adminFetch(`/users/${encodeURIComponent(u.id)}/ban`, { method: "POST", body: { banned, reason: banReason } });
        reload();
      },
      banned ? "Account banned and signed out everywhere." : "Account restored.",
    );

  return (
    <Panel icon={KeyRound} title="Access">
      <p className="text-sm text-muted-2">
        Today: <span className="font-bold text-ink">{roleLabel(u.role)}</span>
        {u.banned && <>, account banned</>}.
      </p>
      {u.role === "rejected" && u.rejectReason && <p className="mt-1 text-sm text-muted-2">Told: “{u.rejectReason}”</p>}

      <div className="mt-4">
        <h3 className="text-sm font-bold">Owner tools</h3>
        {u.role === "blocked" ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" disabled={role.busy} onClick={() => setRole("owner")}>
              Unblock as owner
            </Button>
            <Button size="sm" variant="neutral" disabled={role.busy} onClick={() => setRole("pending")}>
              Unblock and verify again
            </Button>
          </div>
        ) : (
          <>
            <p className="mt-1 text-xs text-muted-2">
              Blocking turns owner tools off at once and stops them asking again. Their live listings stay until they expire, so block those below too.
            </p>
            <div className="mt-2">
              <ConfirmButton confirmText="Block this person" disabled={role.busy} onConfirm={() => setRole("blocked")}>
                Block
              </ConfirmButton>
            </div>
          </>
        )}
        <Note error={role.error} done={role.done} />
      </div>

      <div className="mt-5 border-t border-ink/[0.07] pt-4">
        <h3 className="text-sm font-bold">Account</h3>
        {u.banned ? (
          <Button className="mt-2" size="sm" variant="neutral" disabled={ban.busy} onClick={() => setBan(false)}>
            Restore account
          </Button>
        ) : (
          <>
            <p className="mt-1 text-xs text-muted-2">Banning goes further: it disables sign-in on the app and the website and pauses every listing.</p>
            <Field label="Reason for the ban" hint="Kept in the audit log." className="mt-2">
              <input className={field} value={banReason} onChange={(e) => setBanReason(e.target.value)} maxLength={300} />
            </Field>
            <div className="mt-2">
              <ConfirmButton confirmText="Ban this account" disabled={ban.busy || !banReason.trim()} onConfirm={() => setBan(true)}>
                Ban account
              </ConfirmButton>
            </div>
          </>
        )}
        <Note error={ban.error} done={ban.done} />
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------- plan */

function Plan({ d, reload }: { d: AdminUserDetail; reload: () => void }) {
  const u = d.user;
  const [trial, setTrial] = useState(u.trialEndsAt ? toDateInput(u.trialEndsAt) : "");
  const [open, setOpen] = useState<"activate" | "dates" | null>(d.planRequest ? "activate" : null);
  const [changed, setChanged] = useState<string | null>(null);
  const paid = !!u.plan && ["PREMIUM", "MULTI"].includes(u.plan.tier);
  const t = useAction();
  const now = useNow();
  return (
    <Panel icon={CreditCard} title="Plan and free premium">
      <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[9rem_1fr]">
        <dt className="text-muted-2">Paid plan</dt>
        <dd className="font-semibold">{planText(u.plan, now)}</dd>
        <dt className="text-muted-2">Free premium</dt>
        <dd className="font-semibold">{u.trialEndsAt ? `${u.trialEndsAt > now ? "Until" : "Ended"} ${dateIN(u.trialEndsAt)}` : "None"}</dd>
        {d.planChange && (
          <>
            <dt className="text-muted-2">Dates changed</dt>
            <dd className="text-muted-2">
              {dateIN(d.planChange.at)} by {d.planChange.byName ?? "the team"}: {dateIN(d.planChange.from)} to <span className="font-semibold text-ink">{dateIN(d.planChange.to)}</span>. “{d.planChange.reason}”
            </dd>
          </>
        )}
        {d.planRequest && (
          <>
            <dt className="text-muted-2">Asked for</dt>
            <dd>
              <Pill tone="amber">{planName(d.planRequest.tier)}</Pill>
            </dd>
          </>
        )}
      </dl>

      <form
        className="mt-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void t.run(async () => {
            await adminFetch(`/users/${encodeURIComponent(u.id)}/trial`, { method: "PUT", body: { trialEndsAt: istDayStart(trial) } });
            reload();
          }, "Free premium date changed.");
        }}
      >
        <Field label="Free premium until" className="w-48">
          <input className={field} type="date" value={trial} onChange={(e) => setTrial(e.target.value)} required />
        </Field>
        <Button type="submit" size="sm" variant="neutral" disabled={t.busy || !trial}>
          Change date
        </Button>
      </form>
      <Note error={t.error} done={t.done} />

      <div className="mt-5 border-t border-ink/[0.07] pt-4">
        {open === "activate" ? (
          <ActivatePlan uid={u.id} current={u.plan} defaultTier={d.planRequest?.tier ?? u.plan?.tier ?? "PREMIUM"} onDone={reload} />
        ) : open === "dates" && u.plan ? (
          <PlanDates
            uid={u.id}
            plan={u.plan}
            trialEndsAt={u.trialEndsAt}
            team={d.team}
            onCancel={() => setOpen(null)}
            onDone={(message) => {
              setOpen(null);
              setChanged(message);
              reload();
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { setChanged(null); setOpen("activate"); }}>
              Record a payment
            </Button>
            {paid && (
              <Button size="sm" variant="neutral" onClick={() => { setChanged(null); setOpen("dates"); }}>
                Change plan dates
              </Button>
            )}
          </div>
        )}
        <Note done={changed} />
      </div>

      {d.payments.length > 0 && (
        <div className="mt-5 overflow-x-auto border-t border-ink/[0.07] pt-4">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-bold">Payments</h3>
            <Link href="/revenue" className="text-xs font-bold">Correct or void in Payments &amp; revenue</Link>
          </div>
          <table className="w-full min-w-[480px] text-sm">
            <thead className="text-left text-xs text-muted-2">
              <tr>
                <th className="py-1 font-semibold">Paid on</th>
                <th className="py-1 font-semibold">Plan</th>
                <th className="py-1 text-right font-semibold">Amount</th>
                <th className="py-1 pl-4 font-semibold">UTR</th>
                <th className="py-1 font-semibold">Active until</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/[0.07]">
              {d.payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-1.5 tabular-nums">{dateIN(p.paidOn)}</td>
                  <td className="py-1.5">
                    {planName(p.tier)}, {p.months} {p.months === 1 ? "month" : "months"}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    <span className={p.voided ? "text-muted-2 line-through" : ""}>{rupees(p.amount)}</span>
                    {(p.voided || p.corrected) && <span className="ml-1.5"><Pill tone={p.voided ? "red" : "amber"}>{p.voided ? "Voided" : "Corrected"}</Pill></span>}
                  </td>
                  <td className="py-1.5 pl-4 font-mono text-xs">{p.utr ?? "—"}</td>
                  <td className="py-1.5 tabular-nums">{dateIN(p.activeUntil)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/* ---------------------------------------------------------------- listings */

function Listings({ d, reload }: { d: AdminUserDetail; reload: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel
      icon={Building2}
      title={`Listings (${d.listings.length})`}
      right={
        d.user.role && d.user.role !== "pending" ? (
          <Link href={`/buildings?owner=${encodeURIComponent(d.user.id)}`} className="text-sm font-bold">PGs & buildings</Link>
        ) : undefined
      }
    >
      {d.listings.length === 0 ? (
        <p className="text-sm text-muted-2">No listings.</p>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {d.listings.map((l) => (
            <li key={l.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Link href={`/listings?id=${encodeURIComponent(l.id)}`} className="font-bold text-ink">
                    {l.name}
                  </Link>
                  <p className="text-xs text-muted-2">{[l.locality, l.city].filter(Boolean).join(", ")}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Pill tone={listingStatusTone(l.status)}>{LISTING_STATUS[l.status] ?? l.status}</Pill>
                  {l.adminBlocked && <Pill tone="red">Blocked</Pill>}
                  <Button size="xs" variant="ghost" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}>
                    {l.adminBlocked ? "Unblock" : "Block"}
                  </Button>
                </div>
              </div>
              {open === l.id && (
                <div className="mt-3 rounded-xl admin-well p-3">
                  <BlockListing id={l.id} blocked={l.adminBlocked} reason={l.adminBlockReason} onDone={reload} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ detail */

function Detail({ uid }: { uid: string }) {
  const { data: d, error, loading, reload } = useAdminGet<AdminUserDetail>(`/users/${encodeURIComponent(uid)}`);
  if (error) return <ErrorCallout>Couldn’t open this person: {error}</ErrorCallout>;
  if (loading && !d) return <ListSkeleton rows={2} />;
  if (!d) return null;
  const u = d.user;
  const r = u.ownerRequest;
  return (
    <>
      <Panel
        icon={UserRound}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {u.name || "No name"}
            <Pill tone={roleTone(u.role)}>{roleLabel(u.role)}</Pill>
            {u.banned && <Pill tone="red">Banned</Pill>}
            {u.superAdmin && <Pill tone="blue">Super admin</Pill>}
          </span>
        }
      >
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-2">
          {u.email && <span>{u.email}</span>}
          {u.phone && (
            <a href={`tel:${u.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 font-semibold">
              <Phone className="size-3.5" aria-hidden />
              {formatPhone(u.phone)}
            </a>
          )}
          <CopyId id={u.id} />
        </p>
      </Panel>

      {/* min-w-0: a wide table (payments, listings) scrolls inside its card instead of widening the column past the screen. */}
      <div className="grid items-start gap-x-4 xl:grid-cols-2">
        <div className="min-w-0">
          <Access u={u} reload={reload} />
          {r && (
            <Panel icon={UserRoundPlus} title="Owner request">
              <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[6rem_1fr]">
                <dt className="text-muted-2">Name</dt>
                <dd className="font-semibold">{r.name || "Not given"}</dd>
                <dt className="text-muted-2">Phone</dt>
                <dd>{r.phone ? <a href={`tel:${r.phone.replace(/\s/g, "")}`}>{formatPhone(r.phone)}</a> : "Not given"}</dd>
                <dt className="text-muted-2">Property</dt>
                <dd>
                  {r.address || "No address"}
                  {r.mapLink && /^https?:\/\//i.test(r.mapLink) && (
                    <a href={r.mapLink} target="_blank" rel="noreferrer noopener" className="ml-2 inline-flex items-center gap-1 font-semibold">
                      <MapPin className="size-3.5" aria-hidden />
                      Map
                    </a>
                  )}
                </dd>
                {r.requestedAt && (
                  <>
                    <dt className="text-muted-2">Asked</dt>
                    <dd>{dateIN(r.requestedAt)}</dd>
                  </>
                )}
              </dl>
              {u.role === "pending" && (
                <div className="mt-4 border-t border-ink/[0.07] pt-4">
                  <OwnerRequestActions uid={u.id} onDone={reload} />
                </div>
              )}
            </Panel>
          )}
        </div>
        <div className="min-w-0">
          <Plan d={d} reload={reload} />
          <Listings d={d} reload={reload} />
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ search */

function Results({ q }: { q: string }) {
  const { data, error, loading } = useAdminGet<{ items: AdminUserRow[] }>(`/users?q=${encodeURIComponent(q)}`);
  const now = useNow();
  if (error) return <ErrorCallout>Couldn’t search: {error}</ErrorCallout>;
  if (loading && !data) return <ListSkeleton rows={1} />;
  if (!data?.items.length) return <EmptyState title="No one found">Search needs the full email, the mobile number, the exact name or the user id.</EmptyState>;
  return (
    <section className="admin-card overflow-hidden rounded-2xl">
      <CardHead icon={UsersRound} title="People found" right={<span className="shrink-0 text-xs text-muted-2 tabular-nums">{data.items.length}</span>} />
      <ul className="divide-y divide-ink/[0.07]">
        {data.items.map((u) => (
          <li key={u.id}>
            <Link
              href={`/users?uid=${encodeURIComponent(u.id)}`}
              className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-ink no-underline hover:bg-surface"
            >
              <span className="min-w-0">
                <span className="block font-semibold">{u.name || "No name"}</span>
                <span className="block text-sm text-muted-2">{[u.email, u.phone && formatPhone(u.phone)].filter(Boolean).join(", ") || u.id}</span>
              </span>
              <span className="flex items-center gap-2">
                {u.plan && u.plan.activeUntil > now && <Pill tone="blue">{planName(u.plan.tier)}</Pill>}
                <Pill tone={roleTone(u.role)}>{roleLabel(u.role)}</Pill>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Users() {
  const sp = useSearchParams();
  const router = useRouter();
  const uid = sp.get("uid");
  const q = sp.get("q") ?? "";
  const [input, setInput] = useState(q);
  return (
    <>
      <PageHeader
        title="All users"
        description="Find anyone, tenant or owner, to see their role, plan, free premium and listings, and to block, unblock or activate a plan."
      />
      <form
        role="search"
        className="mb-5 flex max-w-xl items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) router.push(`/users?q=${encodeURIComponent(input.trim())}`);
        }}
      >
        <Field label="Email, mobile number, exact name or user id" className="flex-1">
          <input className={field} value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} />
        </Field>
        <Button type="submit" size="sm" disabled={!input.trim()}>
          <Search aria-hidden />
          Find
        </Button>
      </form>
      {uid ? (
        <>
          {q && (
            <Link href={`/users?q=${encodeURIComponent(q)}`} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
              <ArrowLeft className="size-4" aria-hidden />
              Back to results
            </Link>
          )}
          <Detail key={uid} uid={uid} />
        </>
      ) : q ? (
        <Results q={q} />
      ) : (
        <EmptyState title="Find someone">Owner requests, plan requests and reports link straight to the person too.</EmptyState>
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Users />
    </Suspense>
  );
}
