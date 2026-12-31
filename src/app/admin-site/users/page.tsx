"use client";

import { ArrowLeft, Building2, CreditCard, KeyRound, MapPin, Phone, UserRound, UserRoundPlus, UsersRound, X } from "lucide-react";
import Link from "@/components/ui/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/admin/select";
import {
  CardHead,
  ConfirmButton,
  CopyId,
  EmptyState,
  ErrorCallout,
  Field,
  ListSkeleton,
  Note,
  PAGE_SIZE,
  PageHeader,
  Pager,
  Panel,
  Pill,
  Segmented,
  field,
  useAction,
  useAdminGet,
  useNow,
} from "@/components/admin/ui";
import { PlanDates } from "@/components/admin/team/plan-dates";
import { ActivatePlan } from "@/components/admin/team/activate-plan";
import { AccountEdit, DeleteAccount } from "@/components/admin/team/account-edit";
import { BlockListing } from "@/components/admin/team/block-listing";
import { ACCESS_LABEL, LISTING_STATUS, accessTone, accountTags, hasOwnerTools, listingStatusTone, planName, planText } from "@/components/admin/team/labels";
import { OwnerRequestActions } from "@/components/admin/team/owner-request-actions";
import { adminFetch, dateIN, istDayStart, rupees, toDateInput } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminAccess, AdminUserDetail, AdminUserList, AdminUserListRow, AdminUserWithAccess } from "@/types/api";
import { DatePicker } from "@/components/ui/date-picker";

/* ------------------------------------------------------------------ access */

function Access({ u, caretakerOf, reload }: { u: AdminUserDetail["user"]; caretakerOf: AdminUserDetail["caretakerOf"]; reload: () => void }) {
  const now = useNow();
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
        Today: <span className="font-bold text-ink">{ACCESS_LABEL[u.access]}</span>
        {u.banned && <>, account banned</>}.
      </p>
      {u.access === "superAdmin" && (
        <p className="mt-1 text-sm text-muted-2">Uses the admin console with no plan or payment: plans are only for owner tools.</p>
      )}
      {u.role === "rejected" && u.rejectReason && <p className="mt-1 text-sm text-muted-2">Told: “{u.rejectReason}”</p>}

      {caretakerOf.length > 0 && (
        <div className="mt-4">
          <h3 className="text-sm font-bold">Caretaker of</h3>
          <ul className="mt-1 divide-y divide-ink/[0.07] text-sm">
            {caretakerOf.map((c) => (
              <li key={c.buildingId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  <Link href={`/buildings/${encodeURIComponent(c.buildingId)}`} className="font-semibold">{c.name || "Unnamed building"}</Link>
                  <span className="text-muted-2">, owned by </span>
                  <Link href={`/users?uid=${encodeURIComponent(c.ownerId)}`}>{c.ownerName ?? "an owner"}</Link>
                </span>
                {c.teamUntil <= now && <Pill tone="gray">Paused</Pill>}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted-2">
            Only the owner adds and removes caretakers, in the app. Paused means the owner’s Pro plan has ended: they’re still listed and get access back when it’s renewed.
          </p>
          {u.alsoTenant && (
            <p className="mt-1 text-xs font-semibold text-brand-dark">
              Also linked to a stay that hasn’t ended. A tenant can’t be a caretaker now, so this is from before that rule: the owner can remove them, or the stay can end.
            </p>
          )}
        </div>
      )}

      {/* Only owners have owner tools to block; a blocked owner keeps this to be unblocked. */}
      {hasOwnerTools(u.role, u.requestsStopped) && (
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
      )}

      <div className={hasOwnerTools(u.role, u.requestsStopped) || caretakerOf.length > 0 ? "mt-5 border-t border-ink/[0.07] pt-4" : "mt-4"}>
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
  // Ending free premium sooner than it now runs takes away days they were given: that takes a second click.
  const sooner = !!trial && !!u.trialEndsAt && u.trialEndsAt > now && trial < toDateInput(u.trialEndsAt);
  const saveTrial = () =>
    t.run(async () => {
      await adminFetch(`/users/${encodeURIComponent(u.id)}/trial`, { method: "PUT", body: { trialEndsAt: istDayStart(trial) } });
      reload();
    }, "Free premium date changed.");
  return (
    <Panel icon={CreditCard} title="Plan and free premium">
      {u.access === "superAdmin" && (
        <p className="mb-3 text-sm text-muted-2">This plan only switches on their owner tools. The admin console needs no plan.</p>
      )}
      {u.access === "caretaker" && (
        <p className="mb-3 text-sm text-muted-2">Caretakers work under their owner’s plan. A plan here would only be for owner tools of their own.</p>
      )}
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
          if (!sooner) void saveTrial();
        }}
      >
        <Field label="Free premium until" hint={sooner ? `Sooner than it runs now (${dateIN(u.trialEndsAt!)}).` : undefined} className="w-48">
          {/* Today ends it now; a day already past is never what was meant. */}
          <DatePicker className={field} value={trial} min={toDateInput(now)} required onChange={setTrial} />
        </Field>
        {sooner ? (
          <ConfirmButton confirmText={`Yes, end it on ${dateIN(istDayStart(trial))}`} disabled={t.busy} onConfirm={() => void saveTrial()}>
            Change date
          </ConfirmButton>
        ) : (
          <Button type="submit" size="sm" variant="neutral" disabled={t.busy || !trial}>
            Change date
          </Button>
        )}
      </form>
      <Note error={t.error} done={t.done} />

      <div className="mt-5 border-t border-ink/[0.07] pt-4">
        {open === "activate" ? (
          <ActivatePlan uid={u.id} current={u.plan} defaultTier={d.planRequest?.tier ?? u.plan?.tier ?? "PREMIUM"} onDone={reload} onCancel={() => setOpen(null)} />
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
            <Link href={`/revenue?q=${encodeURIComponent(ledgerSearch(u))}`} className="text-xs font-bold">Correct or void in Payments &amp; revenue</Link>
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
          <span className="flex flex-wrap gap-x-3 gap-y-1 text-sm font-bold">
            <Link href={`/buildings?owner=${encodeURIComponent(d.user.id)}`}>PGs & buildings</Link>
            <Link href={`/listings?owner=${encodeURIComponent(d.user.id)}`}>All listings</Link>
            <Link href={`/visits?ownerId=${encodeURIComponent(d.user.id)}`}>Visit requests</Link>
          </span>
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
  const { data: d, error, loading, reload } = useAdminGet<AdminUserDetail>(`/users/${encodeURIComponent(uid)}`, { keepPrevious: false });
  if (loading && !d) return <ListSkeleton rows={2} />;
  // A failed refresh keeps the person on screen: only a first load that fails has nothing to show.
  if (!d) return error ? <ErrorCallout onRetry={() => void reload()}>Couldn’t open this person: {error}</ErrorCallout> : null;
  const u = d.user;
  const r = u.ownerRequest;
  return (
    <>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t refresh this person: {error}</ErrorCallout>}
      <Panel
        icon={UserRound}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {u.name || "No name"}
            <RolePills u={u} />
          </span>
        }
      >
        {u.signInDeleted && (
          <p className="mb-2 text-sm text-muted-2">
            An old profile: its sign-in no longer exists, so nobody can use it. If this person signed in again, they have a newer account with the same email. You can delete this one below.
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-2">
          {u.email && <span>{u.email}</span>}
          {u.phone && (
            <a href={`tel:${u.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1 font-semibold">
              <Phone className="size-3.5" aria-hidden />
              {formatPhone(u.phone)}
            </a>
          )}
          <CopyId id={u.id} />
          <Link href={`/audit?target=${encodeURIComponent(u.id)}`} className="font-semibold">What the team did on this account</Link>
        </p>
      </Panel>

      {/* min-w-0: a wide table (payments, listings) scrolls inside its card instead of widening the column past the screen. */}
      <div className="grid items-start gap-x-4 xl:grid-cols-2">
        <div className="min-w-0">
          <Access u={u} caretakerOf={d.caretakerOf} reload={reload} />
          <AccountEdit key={u.id} uid={u.id} onSaved={reload} />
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
              {(u.role === "pending" || u.role === "rejected" || u.requestsStopped) && (
                <div className="mt-4 border-t border-ink/[0.07] pt-4">
                  <OwnerRequestActions uid={u.id} state={u.requestsStopped ? "stopped" : u.role === "rejected" ? "rejected" : "pending"} onDone={reload} />
                </div>
              )}
            </Panel>
          )}
        </div>
        <div className="min-w-0">
          {(u.access !== "superAdmin" || hasOwnerTools(u.role, u.requestsStopped) || !!u.plan || !!u.trialEndsAt) && <Plan d={d} reload={reload} />}
          <Listings d={d} reload={reload} />
          {/* Last: the one thing here that can't be undone. */}
          <DeleteAccount uid={u.id} name={u.name ?? ""} />
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------ exact lookup */

function Results({ q, back }: { q: string; back: string }) {
  const { data, error, loading, reload } = useAdminGet<{ items: AdminUserWithAccess[] }>(`/users?q=${encodeURIComponent(q)}`, { keepPrevious: false });
  const now = useNow();
  const again = (
    <p className="mt-3 text-sm">
      <Link href={back} className="font-semibold">Back to all users</Link>
    </p>
  );
  if (error) return <><ErrorCallout onRetry={() => void reload()}>Couldn’t search: {error}</ErrorCallout>{again}</>;
  if (loading && !data) return <ListSkeleton rows={1} />;
  if (!data?.items.length)
    return (
      <>
        <EmptyState title={`No one found for “${q}”`}>Lookup needs the full email, the mobile number, the exact name or the user id. Press Ctrl K (⌘K on a Mac) to try again, or filter the full list.</EmptyState>
        {again}
      </>
    );
  return (
    <section className="admin-card overflow-hidden rounded-2xl">
      <CardHead icon={UsersRound} title={`Lookup: “${q}”`} right={<span className="shrink-0 text-xs text-muted-2 tabular-nums">{data.items.length}</span>} />
      <ul className="divide-y divide-ink/[0.07]">
        {data.items.map((u) => (
          <li key={u.id}>
            <Link
              href={`/users?q=${encodeURIComponent(q)}&uid=${encodeURIComponent(u.id)}`}
              className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-ink no-underline hover:bg-surface"
            >
              <span className="min-w-0">
                <span className="block font-semibold">{u.name || "No name"}</span>
                <span className="block text-sm text-muted-2">{[u.email, u.phone && formatPhone(u.phone)].filter(Boolean).join(", ") || u.id}</span>
              </span>
              <span className="flex items-center gap-2">
                {u.plan && u.plan.activeUntil > now && <Pill tone="blue">{planName(u.plan.tier)}</Pill>}
                <Pill tone={accessTone(u.access)}>{ACCESS_LABEL[u.access]}</Pill>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="border-t border-ink/[0.07] px-5 py-3 text-sm">
        <Link href={back} className="font-semibold">Back to all users</Link>
      </p>
    </section>
  );
}

/* ------------------------------------------------------------- the table */

const WHO = [
  ["all", "Everyone"],
  ["seeker", "Seekers"],
  ["tenant", "Tenants"],
  ["caretaker", "Caretakers"],
  ["owner", "Owners"],
  ["superAdmin", "Super admins"],
] as const satisfies readonly (readonly ["all" | AdminAccess, string])[];
const STATUSES = [
  ["any", "Any status"],
  ["pending", "Owner request waiting"],
  ["rejected", "Owner request rejected"],
  ["blocked", "Owner tools blocked"],
  ["stopped", "Can’t ask to be an owner"],
  ["banned", "Banned"],
  ["noSignIn", "Sign-in deleted"],
] as const;
const PLANS = [
  ["any", "Any plan"],
  ["paid", "Paid plan, active"],
  ["trial", "Free premium, active"],
  ["ended", "Plan ended"],
  ["none", "Never had a plan"],
] as const;
const JOINED = [
  ["any", "Joined any time"],
  ["7", "Joined in the last 7 days"],
  ["30", "Joined in the last 30 days"],
  ["90", "Joined in the last 90 days"],
] as const;
const SORTS = [
  ["new", "Newest first"],
  ["old", "Oldest first"],
  ["seen", "Signed in recently"],
  ["name", "Name, A to Z"],
] as const;
type Opt<T extends readonly (readonly [string, string])[]> = T[number][0];
type Who = Opt<typeof WHO>;
type Status = Opt<typeof STATUSES>;
type PlanFilter = Opt<typeof PLANS>;
type Sort = Opt<typeof SORTS>;

const DAY = 86_400_000;
const pick = <T extends string>(opts: readonly (readonly [T, string])[], v: string | null): T => (opts.find(([o]) => o === v) ?? opts[0])[0];

const matchesWho = (u: AdminUserListRow, who: Who) => who === "all" || u.access === who;
function matchesStatus(u: AdminUserListRow, status: Status) {
  switch (status) {
    case "any": return true;
    case "banned": return u.banned;
    case "noSignIn": return u.signInDeleted;
    case "stopped": return u.requestsStopped;
    case "blocked": return u.role === "blocked" && !u.requestsStopped;
    default: return u.role === status;
  }
}

function matchesPlan(u: AdminUserListRow, plan: PlanFilter, now: number) {
  const paid = !!u.plan && u.plan.activeUntil > now;
  const trial = !!u.trialEndsAt && u.trialEndsAt > now;
  // A super admin needs no plan, and a caretaker works under the owner's, so neither is "ended" or "never had one".
  if ((u.access === "superAdmin" || u.access === "caretaker") && !paid && !trial && (plan === "ended" || plan === "none")) return false;
  switch (plan) {
    case "any": return true;
    case "paid": return paid;
    case "trial": return trial;
    case "ended": return !paid && !trial && (!!u.plan || !!u.trialEndsAt);
    case "none": return !u.plan && !u.trialEndsAt;
  }
}

/** Lowercase name, email, id and phone digits, so a filter matches however the number was typed. */
const haystack = (u: AdminUserListRow) => `${u.name} ${u.email ?? ""} ${u.id} ${u.phone ?? ""} ${(u.phone ?? "").replace(/\D/g, "")}`.toLowerCase();

const SORTERS: Record<Sort, (a: AdminUserListRow, b: AdminUserListRow) => number> = {
  new: (a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0),
  old: (a, b) => (a.joinedAt ?? Infinity) - (b.joinedAt ?? Infinity),
  seen: (a, b) => (b.lastSignInAt ?? 0) - (a.lastSignInAt ?? 0),
  name: (a, b) => (a.name || "￿").localeCompare(b.name || "￿"),
};

/** "Today", "Yesterday", "5 days ago", then the date. */
function ago(at: number | null, now: number) {
  if (at === null) return null;
  const days = Math.floor((now - at) / DAY);
  return days < 1 ? "Today" : days < 2 ? "Yesterday" : days < 30 ? `${days} days ago` : dateIN(at);
}

/** `ago` inside a sentence: "today", "3 days ago", "10 Nov 2026". */
const seenText = (at: number, now: number) => {
  const t = ago(at, now) ?? "";
  return /^\d/.test(t) ? t : t.toLowerCase();
};

function PlanCell({ u, now }: { u: AdminUserListRow; now: number }) {
  const plan = u.plan && u.plan.activeUntil > now ? u.plan : null;
  const trial = u.trialEndsAt && u.trialEndsAt > now ? u.trialEndsAt : null;
  if (u.access === "superAdmin" && !plan && !trial) return <span className="text-muted-2" title="Super admins use the admin console without a plan">Not needed</span>;
  if (u.access === "caretaker" && !plan && !trial) return <span className="text-muted-2" title="Caretakers work under the plan of the owner who added them">Owner’s plan</span>;
  if (plan) return <><Pill tone="blue">{planName(plan.tier)}</Pill><span className="block text-xs text-muted-2">until {dateIN(plan.activeUntil)}</span></>;
  if (trial) return <><Pill tone="green">Free premium</Pill><span className="block text-xs text-muted-2">until {dateIN(trial)}</span></>;
  if (u.plan || u.trialEndsAt) return <span className="text-muted-2">Ended</span>;
  return <span className="text-muted-2">None</span>;
}

/** The person's role, then anything else true of the account (an owner request, owner tools off, caretaking, a ban). */
function RolePills({ u }: { u: Parameters<typeof accountTags>[0] & { access: AdminAccess } }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Pill tone={accessTone(u.access)}>{ACCESS_LABEL[u.access]}</Pill>
      {accountTags(u).map(([label, tone]) => <Pill key={label} tone={tone}>{label}</Pill>)}
    </span>
  );
}

function UserTable({ rows, now, href }: { rows: AdminUserListRow[]; now: number; href: (id: string) => string }) {
  return (
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[56rem] text-left text-sm">
        <thead>
          <tr className="border-b border-ink/[0.07] text-xs text-muted-2">
            <th scope="col" className="px-5 py-3 font-semibold">Person</th>
            <th scope="col" className="px-3 py-3 font-semibold">Phone</th>
            <th scope="col" className="px-3 py-3 font-semibold">Role</th>
            <th scope="col" className="px-3 py-3 font-semibold">Plan</th>
            <th scope="col" className="px-3 py-3 font-semibold">Joined</th>
            <th scope="col" className="px-5 py-3 font-semibold">Last sign-in</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/[0.07]">
          {rows.map((u) => (
            <tr key={u.id} className="relative focus-within:bg-surface hover:bg-surface">
              <td className="max-w-[18rem] px-5 py-3">
                <Link
                  href={href(u.id)}
                  className="block truncate font-bold text-ink no-underline after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand"
                >
                  {u.name || "No name"}
                </Link>
                <span className="block truncate text-xs text-muted-2">{u.email ?? "No email"}</span>
              </td>
              <td className="px-3 py-3 whitespace-nowrap">{u.phone ? formatPhone(u.phone) : <span className="text-muted-2">Not given</span>}</td>
              <td className="px-3 py-3"><RolePills u={u} /></td>
              <td className="px-3 py-3 whitespace-nowrap"><PlanCell u={u} now={now} /></td>
              <td className="px-3 py-3 whitespace-nowrap tabular-nums">{u.joinedAt ? dateIN(u.joinedAt) : <span className="text-muted-2">Unknown</span>}</td>
              <td className="px-5 py-3 whitespace-nowrap tabular-nums">{ago(u.lastSignInAt, now) ?? <span className="text-muted-2">Never</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserCards({ rows, now, href }: { rows: AdminUserListRow[]; now: number; href: (id: string) => string }) {
  return (
    <ul className="divide-y divide-ink/[0.07] xl:hidden">
      {rows.map((u) => (
        <li key={u.id}>
          <Link href={href(u.id)} className="block px-4 py-3 text-ink no-underline hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            <span className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-bold">{u.name || "No name"}</span>
              <RolePills u={u} />
            </span>
            <span className="block truncate text-xs text-muted-2">{[u.phone && formatPhone(u.phone), u.email].filter(Boolean).join(", ") || "No contact"}</span>
            <span className="block text-xs text-muted-2">
              {u.joinedAt ? `Joined ${dateIN(u.joinedAt)}` : "Joined: unknown"}
              {u.lastSignInAt ? `, last signed in ${seenText(u.lastSignInAt, now)}` : ""}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function AllUsers() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const who = pick(WHO, sp.get("who"));
  const status = pick(STATUSES, sp.get("status"));
  const plan = pick(PLANS, sp.get("plan"));
  const joined = pick(JOINED, sp.get("joined"));
  const sort = pick(SORTS, sp.get("sort"));
  const [filter, setFilter] = useState(sp.get("f") ?? "");
  const { data, error, loading, reload } = useAdminGet<AdminUserList>("/users");
  const now = useNow();

  /** Change some list params in the URL (defaults are left out), going back to page 1 unless the page is what changed. */
  const set = (next: Record<string, string>) => {
    // From the address as it is now: useSearchParams can be a keystroke behind the filter box.
    const p = new URLSearchParams(window.location.search);
    if (!("page" in next)) p.delete("page");
    for (const [k, v] of Object.entries(next)) {
      if (!v || v === "all" || v === "any" || v === "new" || (k === "page" && v === "1")) p.delete(k);
      else p.set(k, v);
    }
    const s = p.toString();
    // No navigation: Next keeps useSearchParams in step with replaceState, and typing asks nothing of the server.
    window.history.replaceState(null, "", s ? `${path}?${s}` : path);
  };

  const q = filter.trim().toLowerCase();
  const base = useMemo(() => {
    const since = joined === "any" ? null : now - Number(joined) * DAY;
    return (data?.items ?? []).filter(
      (u) => matchesStatus(u, status) && matchesPlan(u, plan, now) && (since === null || (u.joinedAt ?? 0) >= since) && (!q || haystack(u).includes(q)),
    );
  }, [data, status, plan, joined, q, now]);
  const counts = useMemo(() => Object.fromEntries(WHO.map(([w]) => [w, base.filter((u) => matchesWho(u, w)).length])) as Record<Who, number>, [base]);
  const rows = useMemo(() => base.filter((u) => matchesWho(u, who)).sort((a, b) => SORTERS[sort](a, b) || a.id.localeCompare(b.id)), [base, who, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number(sp.get("page")) || 1));
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (id: string) => {
    const p = new URLSearchParams(sp.toString());
    p.set("uid", id);
    return `/users?${p}`;
  };
  const filtered = who !== "all" || status !== "any" || plan !== "any" || joined !== "any" || !!q;
  const lookup = filter.trim() && (
    <Link href={`/users?q=${encodeURIComponent(filter.trim())}`} className="font-semibold">
      Look up “{filter.trim()}” across every account
    </Link>
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label="Filter by name, email, phone or user id"
          placeholder="Filter by name, email, phone or user id"
          className={`${field} w-full rounded-full px-4 sm:max-w-sm`}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            set({ f: e.target.value.trim() });
          }}
        />
        <Select aria-label="Status" className="min-w-40 flex-1 sm:w-auto sm:flex-none sm:min-w-52" options={STATUSES} value={status} onChange={(v) => set({ status: v })} />
        <Select aria-label="Plan" className="min-w-40 flex-1 sm:w-auto sm:flex-none sm:min-w-44" options={PLANS} value={plan} onChange={(v) => set({ plan: v })} />
        <Select aria-label="Joined" className="min-w-40 flex-1 sm:w-auto sm:flex-none sm:min-w-44" options={JOINED} value={joined} onChange={(v) => set({ joined: v })} />
        {filtered && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setFilter("");
              router.replace(sort === "new" ? path : `${path}?sort=${sort}`, { scroll: false });
            }}
          >
            <X aria-hidden />
            Clear filters
          </Button>
        )}
      </div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="Role"
          options={WHO}
          counts={data ? counts : undefined}
          value={who}
          onChange={(w) => set({ who: w })}
        />
        <Select aria-label="Sort" className="w-full sm:w-auto sm:min-w-48" options={SORTS} value={sort} onChange={(v) => set({ sort: v })} />
      </div>

      {error && !data ? (
        <ErrorCallout onRetry={() => void reload()}>Couldn’t load users: {error}</ErrorCallout>
      ) : loading && !data ? (
        <ListSkeleton />
      ) : !data?.items.length ? (
        <EmptyState title="No accounts yet">People appear here once they sign in on the app or the website.</EmptyState>
      ) : !rows.length ? (
        <EmptyState title="No match">
          No one fits these filters.{lookup && <> {lookup}: the lookup also finds emails typed in a different case.</>}
        </EmptyState>
      ) : (
        <>
          <section className="admin-card overflow-hidden rounded-2xl">
            <CardHead
              icon={UsersRound}
              title={WHO.find(([w]) => w === who)?.[1] ?? "Everyone"}
              right={
                <span className="shrink-0 text-xs text-muted-2 tabular-nums">
                  {rows.length.toLocaleString("en-IN")}
                  {filtered ? ` of ${data.items.length.toLocaleString("en-IN")}${data.capped ? "+" : ""}` : data.capped ? "+" : ""}
                </span>
              }
            />
            <UserCards rows={shown} now={now} href={href} />
            <UserTable rows={shown} now={now} href={href} />
            <Pager page={page} pages={pages} size={PAGE_SIZE} total={rows.length} setPage={(p) => set({ page: String(p) })} />
          </section>
          {data.capped && (
            <p className="mt-3 px-1 text-xs text-muted-2">
              Only the first {data.items.length.toLocaleString("en-IN")} accounts are listed. Find anyone else by typing their email, phone or user id above and choosing the lookup.
              {lookup && <> {lookup}.</>}
            </p>
          )}
          {data.rolesCapped && (
            <p className="mt-3 px-1 text-xs text-muted-2">
              There are too many buildings or stays to read at once, so some caretakers and tenants may show as another role here. Open a person to see their role for sure.
            </p>
          )}
        </>
      )}
    </>
  );
}

/** What finds this person's payments in the ledger: the last ten digits of their number, else their name. */
const ledgerSearch = (u: { phone: string | null; name: string | null }) => (u.phone ? u.phone.replace(/\D/g, "").slice(-10) : (u.name ?? ""));

const FROM: Record<string, [href: string, name: string]> = {
  owners: ["/owners", "owners"],
  "owner-requests": ["/owner-requests", "owner requests"],
  "plan-requests": ["/plan-requests", "plan requests"],
  revenue: ["/revenue", "payments & revenue"],
  team: ["/team", "the admin team"],
  verifications: ["/verifications", "the verification queue"],
};

function Users() {
  const sp = useSearchParams();
  const uid = sp.get("uid");
  const q = sp.get("q");
  const list = new URLSearchParams(sp.toString());
  list.delete("uid");
  list.delete("q");
  list.delete("from");
  const back = list.size ? `/users?${list}` : "/users";
  // Opened from another page's list: go back there, not to the full list of users.
  const origin = FROM[sp.get("from") ?? ""];
  return (
    <>
      <PageHeader
        title="All users"
        description="Every seeker, tenant, caretaker and owner. Filter the list, then open someone to block them, activate a plan or see the places they look after."
      />
      {uid ? (
        <>
          <Link href={origin ? origin[0] : q ? `/users?q=${encodeURIComponent(q)}` : back} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
            <ArrowLeft className="size-4" aria-hidden />
            {origin ? `Back to ${origin[1]}` : q ? "Back to lookup" : "Back to all users"}
          </Link>
          <Detail key={uid} uid={uid} />
        </>
      ) : q !== null ? (
        <Results q={q} back={back} />
      ) : (
        <AllUsers />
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
