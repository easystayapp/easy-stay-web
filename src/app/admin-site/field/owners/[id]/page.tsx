"use client";

import { ArrowLeft, Check, Copy, HousePlus, KeyRound, LinkIcon, Plus, Trash2, UserRound } from "lucide-react";
import Link from "@/components/ui/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AccessPill, BuildingsTable, FIELD, ListingsTable, OwnerForm, PhoneLink, newListingHref } from "@/components/admin/field/parts";
import { CardHead, ConfirmButton, CopyId, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, field, useAction, useAdminGet } from "@/components/admin/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { WhatsAppIcon, WhatsAppLabel } from "@/components/ui/whatsapp-icon";
import { adminFetch, dateIN } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { AdminUserWithAccess, FieldClaimLink, FieldOwnerDetail, FieldOwnerRow } from "@/types/api";

/** How long a claim link works (the server's CLAIM_DAYS). */
const CLAIM_LINK_DAYS = 7;

interface Handover {
  uid: string;
  name: string;
  email: string | null;
  listings: number;
}

/** Moves the owner's listings to their own EasyStay account and makes that account an owner. */
function GiveAccess({ o, listings, hasBuildings, onDone }: { o: FieldOwnerRow; listings: number; hasBuildings: boolean; onDone: () => void }) {
  const [account, setAccount] = useState(o.email ?? "");
  const [given, setGiven] = useState<Handover | null>(null);
  const act = useAction();
  // Moving the listings can't be undone here, and an email is one typo from someone else's: the
  // account is looked up and shown by name, email and mobile number before it can be confirmed.
  const [found, setFound] = useState<{ asked: string; user: AdminUserWithAccess } | null>(null);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const typed = account.trim();
  const match = found?.asked === typed ? found.user : null;
  const find = async () => {
    if (!typed || finding) return;
    const asked = typed;
    setFinding(true);
    setFindError(null);
    try {
      // A read: plain adminFetch, so nothing is told that the console's data changed.
      const { items } = await adminFetch<{ items: AdminUserWithAccess[] }>(`/users?q=${encodeURIComponent(asked)}`);
      // The hand-over itself takes a sign-in email or a user id, nothing else (a name or a number on a profile is anyone's to type).
      const usable = asked.includes("@") ? items : items.filter((u) => u.id === asked);
      if (usable.length === 1) return setFound({ asked, user: usable[0] });
      setFound(null);
      setFindError(
        usable.length > 1
          ? "More than one account matches this email. Open the right one under All users and enter its user id here."
          : asked.includes("@")
            ? "No EasyStay account matches. Ask the owner to sign in at easystay.in once, then try again with that email."
            : "No account has this user id. Enter the email they sign in with, or copy the id from All users.",
      );
    } catch (e) {
      setFound(null);
      setFindError(`Couldn’t look the account up: ${(e as Error).message}`);
    } finally {
      setFinding(false);
    }
  };
  const give = () =>
    void act.run(async () => {
      // What was typed goes to the server, which matches it against the sign-in itself; the look-up above is only what the team is shown.
      setGiven(await adminFetch<Handover>(`/field/owners/${encodeURIComponent(o.id)}/handover`, { method: "POST", body: { account: typed } }));
      onDone();
    }, "Access given.");
  if (o.linkedUid) {
    return (
      <Panel icon={KeyRound} title="Owner access" right={<AccessPill o={o} />}>
        <p className="text-sm text-muted-2">
          {given ? `${given.listings} ${given.listings === 1 ? "listing" : "listings"} moved to ${given.email ?? given.name}. ` : ""}
          {o.name} manages their listings from their own account{o.linkedAt ? ` since ${dateIN(o.linkedAt)}` : ""}. They sign in at easystay.in and open Manage.
        </p>
        <p className="mt-2 text-sm">
          <Link href={`/users?uid=${encodeURIComponent(o.linkedUid)}`} className="font-bold">Open their account</Link>
        </p>
      </Panel>
    );
  }
  return (
    <Panel icon={KeyRound} title="Give owner access" right={<AccessPill o={o} />}>
      <ClaimLink o={o} listings={listings} hasBuildings={hasBuildings} onChanged={onDone} />
      <details className="mt-5 border-t border-ink/[0.07] pt-4">
        <summary className="cursor-pointer text-sm font-bold">Or link an account yourself</summary>
        <p className="mt-2 max-w-[70ch] text-sm text-muted-2">
          For an owner who has already signed in at easystay.in: enter the email they used. Their account becomes an owner and the listings move to it.
        </p>
        <form
          className="mt-3 flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!match) void find();
          }}
        >
          <Field label="Owner’s sign-in email" hint="Or their user id, from All users." error={findError} className="min-w-0 flex-1 basis-64">
            <input
              className={field}
              autoComplete="off"
              spellCheck={false}
              placeholder="owner@gmail.com"
              value={account}
              onChange={(e) => {
                setAccount(e.target.value);
                setFindError(null);
              }}
            />
          </Field>
          {/* Lines up with the input: the label above it is one line of small text. */}
          <Button type="submit" size="sm" variant="neutral" className="mt-5" loading={finding} disabled={!typed || !!match}>
            Find the account
          </Button>
        </form>
        {match && (
          <div className="mt-3 max-w-xl rounded-xl admin-well px-4 py-3 text-sm">
            <p className="text-muted-2">{listings === 1 ? "The 1 listing here moves" : `The ${listings} listings here move`} to this account, which becomes an owner:</p>
            <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[5rem_1fr]">
              <dt className="text-muted-2">Name</dt>
              <dd className="font-bold">{match.name || "No name"}</dd>
              <dt className="text-muted-2">Email</dt>
              <dd className="min-w-0 break-all">{match.email ?? <span className="text-muted-2">None on the account</span>}</dd>
              <dt className="text-muted-2">Mobile</dt>
              <dd>{match.phone ? formatPhone(match.phone) : <span className="text-muted-2">None on the account</span>}</dd>
            </dl>
            {match.phone && match.phone.replace(/\D/g, "").slice(-10) !== o.phone.replace(/\D/g, "").slice(-10) && (
              <p className="mt-2 font-semibold text-warn">This is not the mobile number the team has for {o.name} ({formatPhone(o.phone)}). Check with them before going on.</p>
            )}
            <div className="mt-3">
              <ConfirmButton confirmText="Yes, move the listings" disabled={act.busy} onConfirm={give}>
                Give access to {match.name || "this account"}
              </ConfirmButton>
            </div>
          </div>
        )}
        <Note error={act.error} done={act.done} />
      </details>
      <p className="mt-4 text-xs text-muted-2">Once the owner has access the listings are theirs to change, and the team can no longer edit them here.</p>
    </Panel>
  );
}

const daysLeft = (until: number) => Math.max(1, Math.ceil((until - Date.now()) / 86_400_000));

/**
 * The link the owner opens to take over their listings. It is shown once, when made: only its
 * fingerprint is kept, so a link that was lost is replaced by a new one.
 */
function ClaimLink({ o, listings, hasBuildings, onChanged }: { o: FieldOwnerRow; listings: number; hasBuildings: boolean; onChanged: () => void }) {
  const [link, setLink] = useState<FieldClaimLink | null>(null);
  const [copied, setCopied] = useState(false);
  const act = useAction();
  const path = `/field/owners/${encodeURIComponent(o.id)}/claim`;
  const make = () =>
    void act.run(async () => {
      setLink(await adminFetch<FieldClaimLink>(path, { method: "POST" }));
      onChanged();
    }, "Link ready. Send it to the owner now: it is shown only this once.");
  const cancel = () =>
    void act.run(async () => {
      await adminFetch(path, { method: "DELETE" });
      setLink(null);
      onChanged();
    }, "Link cancelled.");
  const message = link
    ? `Hello ${o.name.split(" ")[0]}, your ${listings === 1 ? "property is" : "properties are"} live on EasyStay. Open this link to manage ${listings === 1 ? "it" : "them"} yourself (edit, pause, repost, see views). It works once, for ${CLAIM_LINK_DAYS} days: ${link.url}`
    : "";
  const out = link ?? o.claim;
  return (
    <div>
      <ol className="max-w-[70ch] list-decimal space-y-1 pl-5 text-sm text-muted-2">
        <li>Make a link and send it to {o.name} on WhatsApp.</li>
        <li>They open it, log in with Google or their mobile number, and confirm their mobile number ({formatPhone(o.phone)}).</li>
        <li>
          Their account becomes an owner and {listings === 1 ? "the 1 listing here moves" : `the ${listings} listings here move`} to it, with photos, views and ratings. Nothing is entered again.
        </li>
      </ol>
      {link && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input readOnly aria-label="Claim link" value={link.url} onFocus={(e) => e.currentTarget.select()} className="admin-field h-10 min-w-0 flex-1 basis-64 rounded-xl px-3 font-mono text-xs text-ink outline-none" />
          <Button
            size="sm"
            variant="neutral"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link.url);
              } catch {
                window.prompt("Copy this link", link.url);
              }
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? <Check aria-hidden className="text-ok" /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
          </Button>
          <a
            href={`https://wa.me/${(o.whatsapp ?? o.phone).replace(/\D/g, "")}?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-ok px-3.5 text-[13px] font-bold text-white no-underline hover:text-white"
          >
            <WhatsAppIcon className="size-4" /> Send on WhatsApp<span className="sr-only"> (new tab)</span>
          </a>
        </div>
      )}
      {out && (
        <p className="mt-3 text-sm text-muted-2">
          {link ? "Send it now: this page won’t show it again. " : `A link made ${o.claim ? `on ${dateIN(o.claim.createdAt)}` : "earlier"} is out. `}
          It works once, for {daysLeft(out.expiresAt)} more {daysLeft(out.expiresAt) === 1 ? "day" : "days"}.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {listings === 0 ? (
          <p className="text-sm text-muted-2">{hasBuildings ? "Put at least one room online first: the link hands over this owner’s listings, and a property with no free bed has none." : "Add a property first: the link hands over this owner’s listings."}</p>
        ) : out ? (
          <>
            <ConfirmButton confirmText="Yes, replace it" disabled={act.busy} onConfirm={make}>Make a new link</ConfirmButton>
            <ConfirmButton confirmText="Yes, cancel it" disabled={act.busy} onConfirm={cancel}>Cancel link</ConfirmButton>
            <span className="text-xs text-muted-2">A new link ends the one that is out.</span>
          </>
        ) : (
          <Button size="sm" loading={act.busy} onClick={make}><LinkIcon aria-hidden /> Make claim link</Button>
        )}
      </div>
      <Note error={act.error} done={act.done} />
    </div>
  );
}

export default function FieldOwnerPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, loading, reload } = useAdminGet<FieldOwnerDetail>(`/field/owners/${encodeURIComponent(id)}`, { keepPrevious: false });
  const [editing, setEditing] = useState(false);
  const del = useAction();
  const o = data?.owner;
  return (
    <>
      <PageHeader title={o?.name ?? "Owner"} description="An owner the team added, and the properties added for them." />
      <Link href={FIELD} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        Add properties
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this owner: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && o && (
          <div className="max-w-5xl">
            <Panel
              icon={UserRound}
              title={o.name}
              right={!o.linkedUid && !editing && <Button size="xs" variant="neutral" onClick={() => setEditing(true)}>Edit</Button>}
            >
              {editing ? (
                <OwnerForm
                  existing={o}
                  onCancel={() => setEditing(false)}
                  onSaved={() => {
                    setEditing(false);
                    void reload();
                  }}
                />
              ) : (
                <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_1fr]">
                  <dt className="text-muted-2">Mobile</dt>
                  <dd><PhoneLink phone={o.phone} /></dd>
                  {o.whatsapp && (
                    <>
                      <dt className="text-muted-2"><WhatsAppLabel>WhatsApp</WhatsAppLabel></dt>
                      <dd><PhoneLink phone={o.whatsapp} /></dd>
                    </>
                  )}
                  <dt className="text-muted-2">Email</dt>
                  <dd className="min-w-0 truncate">{o.email ?? <span className="text-muted-2">Not known</span>}</dd>
                  <dt className="text-muted-2">Address</dt>
                  <dd>{o.address || <span className="text-muted-2">Not given</span>}</dd>
                  <dt className="text-muted-2">Notes</dt>
                  <dd className="max-w-[65ch] whitespace-pre-line">{o.note || <span className="text-muted-2">None</span>}</dd>
                  <dt className="text-muted-2">Added</dt>
                  <dd className="tabular-nums">{dateIN(o.createdAt)}</dd>
                  <dt className="text-muted-2">Record</dt>
                  <dd><CopyId id={o.id} /></dd>
                </dl>
              )}
            </Panel>

            <section className="admin-card mb-4 overflow-hidden rounded-2xl">
              <CardHead
                title="Properties"
                icon={HousePlus}
                right={
                  !o.linkedUid && (
                    <ButtonLink href={newListingHref(o.id)} size="xs" variant="soft">
                      <Plus aria-hidden /> Add property
                    </ButtonLink>
                  )
                }
              />
              {data.listings.length === 0 && data.buildings.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-2">
                  {o.linkedUid ? "No properties were added for this owner." : "No properties yet. Add the first one: a PG or building with its rooms, or a single listing."}
                </p>
              ) : (
                <>
                  {data.buildings.length > 0 && <BuildingsTable rows={data.buildings} />}
                  {data.listings.length > 0 && (
                    <>
                      {data.buildings.length > 0 && <p className="border-t border-ink/[0.07] px-5 pt-4 text-xs font-bold text-muted-2">Single listings</p>}
                      <ListingsTable rows={data.listings} onChanged={() => void reload()} />
                    </>
                  )}
                </>
              )}
            </section>

            <GiveAccess o={o} listings={o.listings} hasBuildings={data.buildings.length > 0} onDone={() => void reload()} />

            {!o.linkedUid && o.listings === 0 && data.buildings.length === 0 && (
              <Panel icon={Trash2} title="Remove">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="max-w-[60ch] text-sm text-muted-2">Added by mistake? An owner with no properties can be removed.</p>
                  <ConfirmButton
                    confirmText="Yes, remove"
                    disabled={del.busy}
                    onConfirm={() =>
                      void del.run(async () => {
                        await adminFetch(`/field/owners/${encodeURIComponent(o.id)}`, { method: "DELETE" });
                        router.push(FIELD);
                      }, "Removed.")
                    }
                  >
                    Remove owner
                  </ConfirmButton>
                </div>
                <Note error={del.error} />
              </Panel>
            )}
          </div>
        )
      )}
    </>
  );
}
