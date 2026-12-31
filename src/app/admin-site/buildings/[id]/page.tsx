"use client";

import { ArrowLeft, Ban, BedDouble, Building2, MessageSquareWarning, UserRound } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { listReturn } from "@/components/admin/list-return";
import { Button } from "@/components/ui/button";
import { CardHead, ConfirmButton, CopyId, EmptyState, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet, useNow } from "@/components/admin/ui";
import { BlockListing } from "@/components/admin/team/block-listing";
import {
  COMPLAINT_CATEGORY, COMPLAINT_STATUS, GENDER_LABEL, KIND_LABEL, Occupancy, UNIT_TYPE_LABEL, complaintTone, teamPaused,
} from "@/components/admin/team/building-parts";
import { LISTING_STATUS, listingStatusTone, planText, roleLabel, roleTone } from "@/components/admin/team/labels";
import { adminFetch, dateIN, monthName, rupees } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminBuildingDetail, AdminRoom, AdminTenancyRow } from "@/types/api";

type Detail = AdminBuildingDetail;

const floorName = (f: number) => (f === 0 ? "Ground floor" : `Floor ${f}`);
const tel = (phone: string) => `tel:${phone.replace(/\s/g, "")}`;

function Figure({ label, value, hint, tone = "ink" }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "ink" | "brand" | "ok" }) {
  return (
    <div className="admin-card rounded-2xl p-4">
      <p className="text-xs font-semibold text-muted-2">{label}</p>
      <p className={`mt-1 text-xl leading-tight font-bold tabular-nums ${tone === "brand" ? "text-brand-dark" : tone === "ok" ? "text-ok" : "text-ink"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-2">{hint}</p>}
    </div>
  );
}

function Summary({ d }: { d: Detail }) {
  const b = d.building;
  const owed = b.pending + b.overdue;
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="admin-card rounded-2xl p-4">
        <p className="mb-1 text-xs font-semibold text-muted-2">Occupied</p>
        <Occupancy occupied={b.occupied} spaces={b.spaces} />
        <p className="mt-1.5 text-xs text-muted-2">{b.toLet} online · {b.vacant} free, not online</p>
      </div>
      <Figure label={`Rent received, ${monthName(b.month)}`} value={rupees(b.collected)} hint={`of ${rupees(b.expected)} due`} tone="ok" />
      <Figure
        label="Still owed"
        value={rupees(owed)}
        hint={owed ? `${rupees(b.pending)} this month · ${rupees(b.overdue)} earlier` : b.staying ? "Everyone paid up" : "No tenants"}
        tone={owed ? "brand" : "ink"}
      />
      <Figure
        label="Complaints open"
        value={b.openComplaints}
        hint={b.waitingComplaints ? `${b.waitingComplaints} waiting for the owner` : "None waiting for the owner"}
        tone={b.waitingComplaints ? "brand" : "ink"}
      />
    </div>
  );
}

function OwnerPanel({ d, now }: { d: Detail; now: number }) {
  const b = d.building;
  const trial = b.ownerTrialEndsAt && b.ownerTrialEndsAt > now ? b.ownerTrialEndsAt : null;
  return (
    <Panel icon={UserRound} title="Owner and caretakers">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={b.ownerId.startsWith("fo_") ? `/field/owners/${encodeURIComponent(b.ownerId)}` : `/users?uid=${encodeURIComponent(b.ownerId)}`} className="font-bold text-ink">{b.ownerName || "No name"}</Link>
          <p className="text-sm text-muted-2">
            {b.ownerPhone ? <a href={tel(b.ownerPhone)} className="font-semibold">{formatPhone(b.ownerPhone)}</a> : "No phone"}
            {" · "}
            {planText(b.ownerPlan, now)}
            {trial ? ` · free premium until ${dateIN(trial)}` : ""}
          </p>
        </div>
        <Pill tone={roleTone(b.ownerRole)}>{roleLabel(b.ownerRole)}</Pill>
      </div>

      <div className="mt-4 border-t border-ink/[0.07] pt-3">
        <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold">
          Caretakers
          {teamPaused(b, now) && <Pill tone="gray">Paused: the Pro plan ended {dateIN(b.teamUntil)}</Pill>}
        </p>
        {d.caretakers.length === 0 && d.invites.length === 0 ? (
          <p className="text-sm text-muted-2">None. The owner manages this property alone.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {d.caretakers.map((c) => (
              <li key={c.uid} className="flex flex-wrap items-center gap-2">
                <Link href={`/users?uid=${encodeURIComponent(c.uid)}`} className="font-semibold">{c.name}</Link>
                <Pill tone={teamPaused(b, now) ? "gray" : "green"}>{teamPaused(b, now) ? "Paused" : "Has access"}</Pill>
              </li>
            ))}
            {d.invites.map((mail) => (
              <li key={mail} className="flex flex-wrap items-center gap-2">
                <span className="break-all">{mail}</span>
                <Pill tone="amber">Invited</Pill>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function Space({ s }: { s: AdminRoom["spaces"][number] }) {
  // A bed someone's record still holds is never shown as free, whatever its status says: the record
  // may be one with no dates (it comes without a name), fixed under “Edit rooms and tenants”.
  const held = s.status === "occupied" || !!s.tenancyId;
  const style =
    held ? "border-ink/10 bg-white text-ink" : s.status === "toLet" ? "border-ok/30 bg-ok-bg text-ok" : "border-dashed border-ink/20 text-muted-2";
  return (
    <li className={`rounded-lg border px-2.5 py-1.5 text-xs ${style}`}>
      <span className="font-bold">{s.name}</span>
      <span className="block truncate">{held ? s.tenant ?? (s.tenancyId ? "Tenant record incomplete" : "Tenant record missing") : s.status === "toLet" ? "Online" : "Free"}</span>
    </li>
  );
}

function Rooms({ d }: { d: Detail }) {
  const floors = [...new Set(d.rooms.map((r) => r.floor))].sort((a, b) => a - b);
  const listingOf = new Map(d.listings.map((l) => [l.id, l]));
  return (
    <section className="admin-card mb-4 overflow-hidden rounded-2xl">
      <CardHead icon={BedDouble} title={`Rooms (${d.rooms.length})`} right={<span className="text-xs text-muted-2 tabular-nums">{d.building.spaces} beds and flats</span>} />
      {d.rooms.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-2">No rooms added yet.</p>
      ) : (
        floors.map((f) => (
          <div key={f} className="border-b border-ink/[0.07] px-4 py-3 last:border-b-0">
            <p className="mb-2 text-xs font-bold text-muted-2">{floorName(f)}</p>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {d.rooms.filter((r) => r.floor === f).map((r) => {
                const listing = r.listingId ? listingOf.get(r.listingId) : undefined;
                return (
                  <li key={r.id} className="rounded-xl admin-well p-3">
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold">{r.name}</p>
                        <p className="text-xs text-muted-2">{UNIT_TYPE_LABEL[r.type] ?? r.type} · {rupees(r.rent)}{r.type === "PG_HOSTEL" ? " a bed" : ""}</p>
                      </div>
                      {listing && (
                        <Link href={`/listings?id=${encodeURIComponent(listing.id)}`} title="Open this room’s listing" className="shrink-0 no-underline">
                          {listing.adminBlocked ? <Pill tone="red">Blocked</Pill> : <Pill tone={listingStatusTone(listing.status)}>{LISTING_STATUS[listing.status] ?? listing.status}</Pill>}
                          <span className="sr-only"> listing: open it</span>
                        </Link>
                      )}
                    </div>
                    <ul className="grid grid-cols-2 gap-1.5">
                      {r.spaces.map((s) => <Space key={s.key} s={s} />)}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

function TenantStatus({ t }: { t: AdminTenancyRow }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {t.unpaid.length ? <Pill tone="red">{t.unpaid.length === 1 ? `${monthName(t.unpaid[0])} unpaid` : `${t.unpaid.length} months unpaid`}</Pill> : <Pill tone="green">Paid up</Pill>}
      {t.notice && <Pill tone="amber">Leaving {dateIN(t.notice.date)}</Pill>}
      {t.linkedUid && (
        <Link href={`/users?uid=${encodeURIComponent(t.linkedUid)}`} className="no-underline">
          <Pill tone="blue">On the app</Pill>
        </Link>
      )}
    </span>
  );
}

function Tenants({ d }: { d: Detail }) {
  return (
    <section className="admin-card mb-4 overflow-hidden rounded-2xl">
      <CardHead
        icon={UserRound}
        title={`Tenants staying (${d.tenants.length})`}
        right={
          <span className="flex items-center gap-3 text-xs">
            {d.pastTenants > 0 && <span className="text-muted-2 tabular-nums">{d.pastTenants} moved out</span>}
            <Link href={d.building.ownerId.startsWith("fo_") ? `/field/buildings/${encodeURIComponent(d.building.id)}` : `/buildings/${encodeURIComponent(d.building.id)}/edit`} className="text-sm font-bold">
              Edit tenants
            </Link>
          </span>
        }
      />
      {d.tenants.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-2">No one is staying here right now.</p>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {d.tenants.map((t) => (
            <li key={t.id} className="grid gap-2 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)] sm:items-start sm:gap-4">
              <div className="min-w-0">
                <p className="font-bold">{t.name || "No name"}</p>
                {t.phone ? <a href={tel(t.phone)} className="text-xs font-semibold whitespace-nowrap">{formatPhone(t.phone)}</a> : <span className="text-xs text-muted-2">No phone</span>}
              </div>
              <div className="min-w-0 text-xs text-muted-2">
                <span className="block text-sm text-ink">{[t.unit && `Room ${t.unit}`, t.bed && t.bed !== "UNIT" && `Bed ${t.bed}`].filter(Boolean).join(", ") || "Room removed"}</span>
                {rupees(t.rent)} a month{t.joinedAt ? ` · since ${dateIN(t.joinedAt)}` : ""}
              </div>
              <div className="min-w-0">
                <TenantStatus t={t} />
                {t.unpaid.length > 1 && <p className="mt-1 text-xs text-muted-2">{t.unpaid.map(monthName).join(", ")}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Complaints({ d }: { d: Detail }) {
  const [all, setAll] = useState(false);
  const open = d.complaints.filter((c) => c.status !== "RESOLVED");
  const shown = all ? d.complaints : open;
  return (
    <section className="admin-card mb-4 overflow-hidden rounded-2xl">
      <CardHead
        icon={MessageSquareWarning}
        title={`Complaints (${open.length} open)`}
        right={
          d.complaints.length > open.length ? (
            <Button size="xs" variant="ghost" aria-pressed={all} onClick={() => setAll(!all)}>{all ? "Open only" : `Show all ${d.complaints.length}`}</Button>
          ) : undefined
        }
      />
      {shown.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted-2">{d.complaints.length ? "Nothing open. Every complaint is resolved." : "No complaints raised here."}</p>
      ) : (
        <ul className="divide-y divide-ink/[0.07]">
          {shown.map((c) => (
            <li key={c.id} className="px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold">{COMPLAINT_CATEGORY[c.category] ?? c.category}</span>
                <Pill tone={complaintTone(c.status)}>{COMPLAINT_STATUS[c.status] ?? c.status}</Pill>
                {c.waiting && <Pill tone="amber">Waiting for the owner</Pill>}
                {c.aboutCaretaker && <Pill>About the caretaker</Pill>}
              </div>
              <p className="mt-0.5 text-xs text-muted-2">
                {[c.tenant, c.room].filter(Boolean).join(", ") || "Tenant record missing"} · raised {dateIN(c.createdAt)}
                {c.resolvedAt ? ` · resolved ${dateIN(c.resolvedAt)}` : c.updatedAt > c.createdAt ? ` · last reply ${dateIN(c.updatedAt)}` : ""}
              </p>
              {c.text && <p className="mt-1.5 max-w-[70ch] whitespace-pre-line">{c.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BlockAll({ d, reload }: { d: Detail; reload: () => void }) {
  const [reason, setReason] = useState("");
  const { busy, error, done, run } = useAction();
  const open = d.listings.filter((l) => !l.adminBlocked).length;
  if (d.listings.length === 0) return null;
  if (open === 0) {
    return (
      <div>
        <p className="text-sm text-muted-2">Every listing of this property is blocked. Unblock them one by one below.</p>
        <Note error={error} done={done} />
      </div>
    );
  }
  const send = () =>
    run(async () => {
      const r = await adminFetch<{ blocked: number; already: number }>(`/buildings/${encodeURIComponent(d.building.id)}/block`, { method: "POST", body: { reason } });
      setReason("");
      reload();
      return r;
    }, `Blocked ${open} ${open === 1 ? "listing" : "listings"}. The owner is told within 15 minutes.`);
  return (
    <div className="rounded-xl admin-well p-3">
      <p className="mb-2 text-sm">
        <span className="font-bold">Block every listing of this property</span>
        <span className="block text-muted-2">
          {open} of {d.listings.length} {d.listings.length === 1 ? "listing" : "listings"} would be blocked; ones already blocked keep their reason. Tenants and rent keep working. Rooms never put online can
          still be listed later: block the owner to stop that.
        </span>
      </p>
      <Field label="Reason" hint="The owner reads this. Within 15 minutes the listings are paused and removed from search.">
        <input className={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </Field>
      <div className="mt-2">
        <ConfirmButton confirmText={`Block ${open} now`} disabled={busy || !reason.trim()} onConfirm={() => void send()}>
          <Ban aria-hidden /> Block all listings
        </ConfirmButton>
      </div>
      <Note error={error} done={done} />
    </div>
  );
}

function Listings({ d, reload }: { d: Detail; reload: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Panel icon={Building2} title={`Listings (${d.listings.length})`}>
      {d.listings.length === 0 ? (
        <p className="text-sm text-muted-2">No room of this property has been put online yet.</p>
      ) : (
        <>
          <BlockAll d={d} reload={reload} />
          <ul className="mt-2 divide-y divide-ink/[0.07]">
            {d.listings.map((l) => (
              <li key={l.id} className="py-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <Link href={`/listings?id=${encodeURIComponent(l.id)}`} className="font-bold text-ink">{l.name}</Link>
                    <p className="text-xs text-muted-2">
                      {l.rent ? `${rupees(l.rent)} · ` : ""}
                      {l.expiresAt ? (l.status === "ACTIVE" ? `online until ${dateIN(l.expiresAt)}` : `last online until ${dateIN(l.expiresAt)}`) : l.publishedAt ? `put online ${dateIN(l.publishedAt)}` : "never published"}
                    </p>
                    {l.adminBlocked && <p className="mt-1 text-xs"><span className="font-bold">Blocked:</span> {l.adminBlockReason || "No reason given"}</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                    <Pill tone={listingStatusTone(l.status)}>{LISTING_STATUS[l.status] ?? l.status}</Pill>
                    {l.adminBlocked && <Pill tone="red">Blocked</Pill>}
                    <Button size="xs" variant="ghost" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}>
                      {l.adminBlocked ? "Unblock" : "Block"}
                    </Button>
                  </div>
                </div>
                {open === l.id && (
                  <div className="mt-3 rounded-xl admin-well p-3">
                    <BlockListing id={l.id} blocked={l.adminBlocked} reason={l.adminBlockReason} onDone={() => { setOpen(null); reload(); }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const now = useNow();
  const router = useRouter();
  const { data: d, error, loading, reload } = useAdminGet<Detail>(`/buildings/${encodeURIComponent(id)}`, { keepPrevious: false });
  // Back to the list as it was filtered. When the list is the page just before this one, step Back to
  // it (the browser brings it back as it was left); otherwise this is a link to the list with its filters.
  const [list] = useState(() => listReturn("/buildings"));
  const back = (
    <Link
      href={list.href}
      onClick={(e) => {
        // A plain click only: a new tab or window still gets the link.
        if (!list.isPrevious || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        router.back();
      }}
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold"
    >
      <ArrowLeft className="size-4" aria-hidden /> PGs & buildings
    </Link>
  );
  const failed = error && <ErrorCallout onRetry={() => void reload()}>Couldn’t {d ? "refresh" : "load"} this property: {error}</ErrorCallout>;

  // A failed refresh keeps the property on screen, with the error above it: only a first load that fails has nothing to show.
  if (!d) return <>{back}{failed || (loading ? <ListSkeleton rows={4} /> : <EmptyState title="Property not found" />)}</>;
  const b = d.building;

  return (
    <>
      {back}
      {failed}
      <PageHeader
        title={b.name || "No name"}
        description={
          <>
            {KIND_LABEL[b.kind] ?? b.kind} · {GENDER_LABEL[b.gender] ?? b.gender}
            {b.food ? " · food served" : ""} · {b.address || "No address"}
          </>
        }
        actions={
          <span className="flex flex-wrap items-center gap-3">
            {b.ownerId.startsWith("fo_") ? (
              <Link href={`/field/buildings/${encodeURIComponent(b.id)}`} className="text-sm font-bold">Edit under Add properties</Link>
            ) : (
              <Link href={`/buildings/${encodeURIComponent(b.id)}/edit`} className="text-sm font-bold">Edit rooms and tenants</Link>
            )}
            <CopyId id={b.id} />
          </span>
        }
      />
      <Summary d={d} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <Rooms d={d} />
          <Tenants d={d} />
          <Complaints d={d} />
        </div>
        <div className="min-w-0">
          <OwnerPanel d={d} now={now} />
          <Listings d={d} reload={() => void reload()} />
          <p className="px-1 text-xs text-muted-2">
            Added {dateIN(b.createdAt)}. Rooms, tenants and rent are the owner’s records: a super admin can correct them under “Edit rooms and tenants”, and every change is logged. <Link href={`/audit?target=${encodeURIComponent(b.id)}`}>Actions on this property</Link>
          </p>
        </div>
      </div>
    </>
  );
}
