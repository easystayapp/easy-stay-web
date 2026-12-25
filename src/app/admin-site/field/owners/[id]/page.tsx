"use client";

import { ArrowLeft, HousePlus, KeyRound, Plus, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AccessPill, FIELD, ListingsTable, OwnerForm, PhoneLink, newListingHref } from "@/components/admin/field/parts";
import { CardHead, ConfirmButton, CopyId, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, field, useAction, useAdminGet } from "@/components/admin/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { adminFetch, dateIN } from "@/lib/client/admin-api";
import type { FieldOwnerDetail, FieldOwnerRow } from "@/types/api";

interface Handover {
  uid: string;
  name: string;
  email: string | null;
  listings: number;
}

/** Moves the owner's listings to their own EasyStay account and makes that account an owner. */
function GiveAccess({ o, listings, onDone }: { o: FieldOwnerRow; listings: number; onDone: () => void }) {
  const [account, setAccount] = useState(o.email ?? "");
  const [given, setGiven] = useState<Handover | null>(null);
  const act = useAction();
  const give = () =>
    void act.run(async () => {
      setGiven(await adminFetch<Handover>(`/field/owners/${encodeURIComponent(o.id)}/handover`, { method: "POST", body: { account } }));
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
      <ol className="max-w-[70ch] list-decimal space-y-1 pl-5 text-sm text-muted-2">
        <li>Ask {o.name} to open easystay.in and sign in with Google once. That creates their account.</li>
        <li>Enter the email they signed in with below.</li>
        <li>
          Their account becomes an owner and {listings === 0 ? "any listings you add before then move" : listings === 1 ? "the 1 listing here moves" : `the ${listings} listings here move`} to it, with photos, views and ratings. Nothing is entered again.
        </li>
      </ol>
      <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => e.preventDefault()}>
        <Field label="Owner’s sign-in email" hint="Or their user id, from All users." className="min-w-0 flex-1 basis-64">
          <input className={field} autoComplete="off" spellCheck={false} placeholder="owner@gmail.com" value={account} onChange={(e) => setAccount(e.target.value)} />
        </Field>
        {/* The hint sits under the field; the button lines up with the input, not the hint. */}
        <span className="pb-5">
          <ConfirmButton confirmText="Yes, move the listings" disabled={act.busy || !account.trim()} onConfirm={give}>
            Give access
          </ConfirmButton>
        </span>
      </form>
      <p className="text-xs text-muted-2">After this the listings are theirs to change, and the team can no longer edit them here.</p>
      <Note error={act.error} done={act.done} />
    </Panel>
  );
}

export default function FieldOwnerPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error, loading, reload } = useAdminGet<FieldOwnerDetail>(`/field/owners/${encodeURIComponent(id)}`);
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
      {error && <ErrorCallout>Couldn’t open this owner: {error}</ErrorCallout>}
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
                      <dt className="text-muted-2">WhatsApp</dt>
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
              {data.listings.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-2">
                  {o.linkedUid ? "No properties were added for this owner." : "No properties yet. Add the first one: it goes live as soon as you publish it."}
                </p>
              ) : (
                <ListingsTable rows={data.listings} onChanged={() => void reload()} />
              )}
            </section>

            <GiveAccess o={o} listings={data.listings.length} onDone={() => void reload()} />

            {!o.linkedUid && data.listings.length === 0 && (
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
