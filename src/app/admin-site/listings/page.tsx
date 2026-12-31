"use client";

import { ArrowLeft, BadgeCheck, Ban, Building2, HeartPulse, ListFilter, Search, ShieldCheck } from "lucide-react";
import Link from "@/components/ui/link";
import { BlockListing } from "@/components/admin/team/block-listing";
import { LISTING_STATUS, listingStatusTone } from "@/components/admin/team/labels";
import { stackTable } from "@/components/manage/ui";
import type { AdminListingRow } from "@/types/api";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useId, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/admin/select";
import { tickNoteProblem } from "@/components/admin/tick-note";
import { TickNoteField } from "@/components/admin/tick-note-field";
import {
  CardHead,
  CopyId,
  EmptyState,
  ErrorCallout,
  Field,
  ListSkeleton,
  Note,
  PageHeader,
  Pager,
  Panel,
  Pill,
  field,
  useAction,
  useAdminGet,
  usePaged,
} from "@/components/admin/ui";
import { adminFetch, dateIN, rupees } from "@/lib/client/admin-api";
import { PROPERTY_TYPE_LABEL } from "@/lib/domain/catalog";
import type { PropertyType } from "@/lib/domain/types";
import { WOMEN_FIRST_CHECKS, WOMEN_FIRST_LABEL, WOMEN_FIRST_VALID_DAYS, womenFirstUntil, type PropertySafety, type WomenFirstChecks } from "@/lib/domain/ops";

interface Listing {
  /** The property this room's listing belongs to; null for a listing on its own. */
  buildingId: string | null;
  featuredUntil: number | null;
  id: string;
  title: string;
  type: string;
  status: string;
  rent: number;
  city: string;
  locality: string;
  ownerId: string;
  ownerName: string | null;
  ownerEmail: string | null;
  photo: string | null;
  safety: PropertySafety;
  adminBlocked: boolean;
  adminBlockReason: string | null;
  /** Added by the team for an owner with no account yet (Add properties). */
  addedByTeam?: boolean;
}

const isPast = (ms: number, now = Date.now()) => now > ms;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase().replaceAll("_", " ");

function WomenFirstPanel({ l, reload }: { l: Listing; reload: () => void }) {
  const [checks, setChecks] = useState<WomenFirstChecks>(l.safety.womenFirst);
  const [note, setNote] = useState("");
  const act = useAction();
  const until = womenFirstUntil(l.safety.womenFirst);
  const live = until !== null && !isPast(until);
  return (
    <Panel
      icon={ShieldCheck}
      title="Women-First"
      right={
        live ? (
          <Pill tone="green">Badge live until {dateIN(until)}</Pill>
        ) : (
          <Pill tone={until ? "amber" : "gray"}>{until ? "Lapsed, visit again" : "Not verified"}</Pill>
        )
      }
    >
      <p className="mb-3 text-sm text-muted-2">
        Tick only what you confirmed on a site visit. All three earn the Women-First badge for {WOMEN_FIRST_VALID_DAYS} days, and saving restarts that clock.
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Checks confirmed on the visit</legend>
        {WOMEN_FIRST_CHECKS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-primary" checked={checks[k]} onChange={(e) => setChecks({ ...checks, [k]: e.target.checked })} />{" "}
            {WOMEN_FIRST_LABEL[k]}
          </label>
        ))}
      </fieldset>
      <Field label="Visit notes" hint="Kept in the audit log." className="mt-3">
        <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button
        className="mt-3"
        size="sm"
        disabled={act.busy}
        onClick={() =>
          act.run(async () => {
            await adminFetch(`/properties/${l.id}/women-first`, { method: "PUT", body: { ...checks, note } });
            reload();
          }, "Saved.")
        }
      >
        Save checks
      </Button>
      <Note error={act.error} done={act.done} />
    </Panel>
  );
}

/** The green "Verified by EasyStay" tick seekers see beside the listing's name. */
function VerifiedPanel({ l, reload }: { l: Listing; reload: () => void }) {
  const [note, setNote] = useState("");
  // The server's refusal for a missing note, shown under the note's own box.
  const [noteProblem, setNoteProblem] = useState<string | null>(null);
  const act = useAction();
  const on = l.safety.verified === true;
  // The tick tells seekers the team checked the place: giving it needs a word on how, and the button
  // stays off until there is one. Taking it away does not.
  const needsNote = !on && !note.trim();
  return (
    <Panel
      icon={BadgeCheck}
      title="Verified by EasyStay"
      right={on ? <Pill tone="green">Tick showing{l.safety.verifiedAt ? ` since ${dateIN(l.safety.verifiedAt)}` : ""}</Pill> : <Pill tone="gray">No tick</Pill>}
    >
      <p className="mb-3 text-sm text-muted-2">
        A green tick beside the listing’s name on easystay.in. Give it only once the team has visited the place or confirmed it with the owner on a call.
      </p>
      {on ? (
        <Field label="Why it is being removed" optional hint="Kept in the audit log.">
          <input className={field} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      ) : (
        <TickNoteField
          value={note}
          onChange={(v) => {
            setNote(v);
            setNoteProblem(null);
          }}
          error={noteProblem}
        />
      )}
      <Button
        className="mt-3"
        size="sm"
        variant={on ? "neutral" : "primary"}
        disabled={act.busy || needsNote}
        onClick={() =>
          act.run(async () => {
            setNoteProblem(null);
            try {
              await adminFetch(`/properties/${l.id}/verified`, { method: "PUT", body: { verified: !on, note: note.trim() } });
            } catch (e) {
              if (!on) setNoteProblem(tickNoteProblem(e));
              throw e;
            }
            setNote("");
            reload();
          }, on ? "Tick removed." : "Seekers now see the green tick.")
        }
      >
        {on ? "Remove the tick" : "Give the green tick"}
      </Button>
      {needsNote && <p className="mt-2 text-xs text-muted-2">Fill in how it was confirmed to give the tick.</p>}
      <Note error={noteProblem ? null : act.error} done={act.done} />
    </Panel>
  );
}

function Detail({ l, reload }: { l: Listing; reload: () => void }) {
  const [score, setScore] = useState(l.safety.healthScore?.toString() ?? "");
  const [publish, setPublish] = useState(l.safety.healthPublished);
  const [note, setNote] = useState("");
  const health = useAction();
  const mod = useAction();
  const nocs = [
    ["Fire", l.safety.noc.fire],
    ["Structural", l.safety.noc.structural],
    ["Electrical", l.safety.noc.electrical],
  ] as const;
  return (
    <div className="grid max-w-5xl gap-x-4 lg:grid-cols-2">
      <Panel icon={Building2} title="Listing" right={<ButtonLink size="sm" variant="neutral" href={`/listings/${encodeURIComponent(l.id)}`}>Edit, feature or delete</ButtonLink>}>
        <div className="flex gap-4">
          {l.photo && (
            // Signed storage URL from the admin API: next/image can't optimise it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={l.photo} alt="" width={96} height={96} className="size-24 shrink-0 rounded-xl bg-ink/[0.06] object-cover" />
          )}
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-balance">{l.title}</h3>
            <p className="text-sm text-muted-2">
              {PROPERTY_TYPE_LABEL[l.type.toLowerCase() as PropertyType] ?? sentence(l.type)} in {l.locality}, {l.city}
            </p>
            <p className="mt-0.5 font-bold tabular-nums">
              {rupees(l.rent)}
              <span className="font-normal text-muted-2"> a month</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill tone={listingStatusTone(l.status.toUpperCase())}>{LISTING_STATUS[l.status.toUpperCase()] ?? sentence(l.status)}</Pill>
              {l.featuredUntil && <Pill tone="amber">Featured until {dateIN(l.featuredUntil)}</Pill>}
              {l.adminBlocked && <Pill tone="red">Blocked by EasyStay</Pill>}
              {l.safety.hidden && <Pill tone="red">Hidden on the website</Pill>}
              {l.safety.ownerKycVerified && (
                <Pill tone="blue">
                  <BadgeCheck className="size-3" aria-hidden />
                  Owner verified
                </Pill>
              )}
            </div>
          </div>
        </div>
        <dl className="mt-4 grid gap-x-4 gap-y-2 border-t border-ink/[0.07] pt-4 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-2">Listing</dt>
          <dd>
            <CopyId id={l.id} />
          </dd>
          <dt className="text-muted-2">Owner</dt>
          <dd className="min-w-0">
            <Link href={l.addedByTeam ? `/field/owners/${encodeURIComponent(l.ownerId)}` : `/users?uid=${encodeURIComponent(l.ownerId)}`} className="block font-semibold">
              {l.ownerName ?? "No name"}
            </Link>
            {l.addedByTeam && <span className="block text-muted-2">Added by the team. The owner has no account yet.</span>}
            {l.ownerEmail && <span className="block truncate text-muted-2">{l.ownerEmail}</span>}
            <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <CopyId id={l.ownerId} />
              <Link href={`/listings?owner=${encodeURIComponent(l.ownerId)}`} className="font-semibold">All their listings</Link>
            </span>
          </dd>
          {l.buildingId && (
            <>
              <dt className="text-muted-2">Property</dt>
              <dd>
                <Link href={l.addedByTeam ? `/field/buildings/${encodeURIComponent(l.buildingId)}` : `/buildings/${encodeURIComponent(l.buildingId)}`} className="font-semibold">
                  Open the property this room belongs to
                </Link>
              </dd>
            </>
          )}
          <dt className="text-muted-2">NOCs</dt>
          <dd>
            <ul className="space-y-0.5">
              {nocs.map(([name, ms]) => (
                <li key={name} className="flex gap-2">
                  <span className="w-20 text-muted-2">{name}</span>
                  {ms ? (
                    <span className={`font-semibold tabular-nums ${isPast(ms) ? "text-brand-dark" : ""}`}>
                      {dateIN(ms)}
                      {isPast(ms) ? ", expired" : ""}
                    </span>
                  ) : (
                    <span className="text-muted-2">None on file</span>
                  )}
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      </Panel>
      <Panel icon={HeartPulse} title="Health score">
        <div className="flex flex-wrap items-end gap-4">
          <Field label="Score out of 100" className="w-36">
            <input className={field} type="number" inputMode="numeric" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} />
          </Field>
          <label className="flex h-10 items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-primary" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Show it to seekers
          </label>
        </div>
        <Field label="Reason for the change" hint="Kept in the audit log." className="mt-3">
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button
          className="mt-3"
          size="sm"
          disabled={health.busy || score === ""}
          onClick={() =>
            health.run(async () => {
              await adminFetch(`/properties/${l.id}/health`, { method: "PUT", body: { score: Number(score), publish, note } });
              reload();
            }, "Saved.")
          }
        >
          Save score
        </Button>
        <Note error={health.error} done={health.done} />
      </Panel>
      <VerifiedPanel l={l} reload={reload} />
      <WomenFirstPanel l={l} reload={reload} />
      <Panel icon={Ban} title={l.adminBlocked ? "Blocked listing" : "Block listing"}>
        <BlockListing id={l.id} blocked={l.adminBlocked} reason={l.adminBlockReason} onDone={reload} />
        {l.safety.hidden && (
          <div className="mt-4 border-t border-ink/[0.07] pt-3">
            <p className="text-sm text-muted-2">
              <span className="font-bold text-ink">Also hidden on the website:</span> {l.safety.hiddenReason}
            </p>
            <Button
              className="mt-2"
              size="sm"
              variant="neutral"
              disabled={mod.busy}
              onClick={() =>
                mod.run(async () => {
                  await adminFetch(`/properties/${l.id}/moderate`, { method: "POST", body: { hide: false } });
                  reload();
                }, "Shown on the website again. The owner has to resume it.")
              }
            >
              Show on the website again
            </Button>
            <Note error={mod.error} done={mod.done} />
          </div>
        )}
      </Panel>
    </div>
  );
}

interface City {
  name: string;
  label: string;
}

/** Jumps straight to one listing by its id. In the Filters card's head; on phones, a row of its own. */
function OpenById({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const inputId = useId();
  return (
    <form
      role="search"
      className={`items-center gap-2 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (input.trim()) router.push(`/listings?id=${encodeURIComponent(input.trim())}`);
      }}
    >
      <label className="sr-only" htmlFor={inputId}>
        Listing id
      </label>
      <input
        id={inputId}
        className={`${field} h-9 min-w-0 flex-1 font-mono sm:w-56 sm:flex-none`}
        placeholder="Open by listing id"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        spellCheck={false}
      />
      <Button type="submit" size="sm" variant="neutral" disabled={!input.trim()}>
        <Search aria-hidden />
        Open
      </Button>
    </form>
  );
}

function Results() {
  const sp = useSearchParams();
  const router = useRouter();
  const cities = useAdminGet<{ items: City[] }>("/cities").data?.items ?? [];
  const filters = { city: sp.get("city") ?? "", status: sp.get("status") ?? "", blocked: sp.get("blocked") ?? "", owner: sp.get("owner") ?? "" };
  const set = (k: keyof typeof filters, v: string) => {
    const next = new URLSearchParams(sp);
    if (v) next.set(k, v);
    else next.delete(k);
    router.replace(`/listings?${next}`, { scroll: false });
  };
  const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
  const { data, error, loading, reload } = useAdminGet<{ items: AdminListingRow[] }>(`/properties?${qs}`);
  const cityLabel = (name: string) => cities.find((c) => c.name === name)?.label ?? name;
  const paged = usePaged(data?.items ?? [], qs.toString());

  return (
    <>
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead icon={ListFilter} title="Filters" right={<OpenById className="hidden sm:flex" />} />
        <OpenById className="flex border-b border-ink/[0.07] p-4 sm:hidden" />
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="City">
            <Select value={filters.city} onChange={(v) => set("city", v)} options={[["", "All cities"], ...cities.map((c) => [c.name, c.label] as const)]} />
          </Field>
          <Field label="Status">
            <Select value={filters.status} onChange={(v) => set("status", v)} options={[["", "Any status"], ...Object.entries(LISTING_STATUS)]} />
          </Field>
          <Field label="Owner id">
            <input
              key={filters.owner}
              className={`${field} font-mono`}
              defaultValue={filters.owner}
              onBlur={(e) => set("owner", e.target.value.trim())}
              onKeyDown={(e) => e.key === "Enter" && set("owner", e.currentTarget.value.trim())}
              spellCheck={false}
            />
          </Field>
          <label className="flex items-end gap-2 pb-2.5 text-sm font-semibold">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={filters.blocked === "1"}
              onChange={(e) => set("blocked", e.target.checked ? "1" : "")}
            />{" "}
            Blocked only
          </label>
        </div>
      </section>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t search listings: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : data?.items.length === 0 ? (
        <>
          <EmptyState title="No listings match">Try another city or status, or clear the filters.</EmptyState>
          {qs.size > 0 && (
            <p className="mt-3 text-center">
              <Button size="sm" variant="neutral" onClick={() => router.replace("/listings", { scroll: false })}>Clear filters</Button>
            </p>
          )}
        </>
      ) : (
        <section className="admin-card overflow-hidden rounded-2xl">
          <CardHead
            icon={Building2}
            title="Listings"
            right={<span className="shrink-0 text-xs text-muted-2 tabular-nums">{data?.items.length ?? 0} found</span>}
          />
          <div className="@container relative overflow-x-auto">
            <table className={`w-full text-sm @[34rem]:min-w-[640px] ${stackTable}`}>
              <thead className="border-b admin-well text-left text-xs text-muted-2">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Listing
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Where
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                    Rent
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    Posted
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.07]">
                {paged.rows.map((l) => (
                  <tr key={l.id} className="relative focus-within:bg-surface hover:bg-surface">
                    <td className="px-4 py-2.5">
                      {/* The link's ::after covers the row, so the whole row opens the listing. */}
                      <Link
                        href={`/listings?${new URLSearchParams([...qs, ["id", l.id]])}`}
                        className="font-bold text-ink no-underline outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand"
                      >
                        {l.name}
                      </Link>
                      {l.adminBlocked && (
                        <span className="ml-2">
                          <Pill tone="red">Blocked</Pill>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-2">{[l.locality, cityLabel(l.city)].filter(Boolean).join(", ")}</td>
                    <td className="px-4 py-2.5">
                      <Pill tone={listingStatusTone(l.status)}>{LISTING_STATUS[l.status] ?? l.status}</Pill>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{l.rent != null ? rupees(l.rent) : "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums text-muted-2">{l.publishedAt ? dateIN(l.publishedAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && data.items.length >= 100 && (
              <p className="border-t px-4 py-2 text-xs text-muted-2">Showing the first {data.items.length}. Narrow the filters to see the rest.</p>
            )}
          </div>
          <Pager {...paged} />
        </section>
      )}
    </>
  );
}

function Listings() {
  const sp = useSearchParams();
  const id = sp.get("id");
  // One listing by its id: while another loads, show that it is loading, not the last one's panel and buttons.
  const { data, error, loading, reload } = useAdminGet<Listing>(id ? `/properties/${encodeURIComponent(id)}` : null, { keepPrevious: false });
  // The list's filters ride along in the address, so going back shows the same list.
  const list = new URLSearchParams(sp);
  list.delete("id");
  return (
    <>
      <PageHeader
        title="Listings"
        description="Find any listing to edit, pause, feature, block or delete it, score it or record a visit."
      />
      {!id ? (
        <Results />
      ) : (
        <>
          <Link href={list.size ? `/listings?${list}` : "/listings"} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
            <ArrowLeft className="size-4" aria-hidden />
            {list.size ? "Back to the filtered list" : "All listings"}
          </Link>
          {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open that listing: {error}</ErrorCallout>}
          {loading && !data ? <ListSkeleton rows={2} /> : data && <Detail key={data.id} l={data} reload={reload} />}
        </>
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Listings />
    </Suspense>
  );
}
