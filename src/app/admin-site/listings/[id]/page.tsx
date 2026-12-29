"use client";

import { ArrowLeft, ArrowRight, ExternalLink, Sparkles, Trash2, Wrench } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ConfirmButton, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, announceAdminChange, field, useAction, useAdminGet } from "@/components/admin/ui";
import { ListingForm, type ListingFormBackend } from "@/components/manage/listing-form";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { listingUrl } from "@/components/manage/website-link";
import { Button } from "@/components/ui/button";
import { adminFetch, adminUploadPhoto, dateIN } from "@/lib/client/admin-api";
import type { ListingAction } from "@/lib/domain/listing";
import type { AdminListingEdit } from "@/types/api";

const back = (id: string) => `/listings?id=${encodeURIComponent(id)}`;
const api = (id: string, rest = "edit") => `/properties/${encodeURIComponent(id)}/${rest}`;

function backendFor(d: AdminListingEdit): ListingFormBackend {
  const id = d.editable.id;
  return {
    listHref: back(id),
    drafts: false,
    noDelete: true,
    create: async () => ({ id }),
    update: async (_id, input) => {
      await adminFetch(api(id), { method: "PUT", body: { input } });
      // The form saves without useAction: say so here, or the listing's page (and this form, opened again) shows what was kept from before the save.
      announceAdminChange();
    },
    publish: async () => {},
    remove: async () => {},
    publishedHref: () => back(id),
    upload: (file) => adminUploadPhoto(d.owner.id, file),
    contactNote: (
      <>
        {d.owner.name || "The owner"}’s listing contact number. Change it from <Link href={`/users?uid=${encodeURIComponent(d.owner.id)}`} className="font-bold">their account</Link>.
      </>
    ),
  };
}

/** Pause, resume, repost and mark rented, as the owner can. */
function Status({ d, onDone }: { d: AdminListingEdit; onDone: (d: AdminListingEdit) => void }) {
  const act = useAction();
  const l = d.editable;
  const run = (action: ListingAction, ok: string) => act.run(async () => onDone(await adminFetch<AdminListingEdit>(api(l.id, "actions"), { method: "POST", body: { action } })), ok);
  const blocked = !!l.adminBlockReason;
  return (
    <Panel icon={Wrench} title="Status" right={<ListingStatusPill status={l.status} blocked={blocked} />}>
      <div className="flex flex-wrap items-center gap-2">
        {l.status === "active" && <Button size="sm" variant="neutral" disabled={act.busy} onClick={() => void run("pause", "Paused.")}>Pause</Button>}
        {l.status === "paused" && <Button size="sm" variant="soft" disabled={act.busy} onClick={() => void run("resume", "Live again.")}>Resume</Button>}
        {(l.status === "active" || l.status === "paused") && (
          <ConfirmButton confirmText="Yes, mark rented" disabled={act.busy} onConfirm={() => void run("mark_rented", "Marked as rented.")}>Mark rented</ConfirmButton>
        )}
        {(l.status === "expired" || l.status === "rented") && <Button size="sm" variant="soft" disabled={act.busy} onClick={() => void run("repost", "Live for another 15 days.")}>Repost for 15 days</Button>}
        {l.status === "draft" && <span className="text-sm text-muted-2">A draft: the owner has not published it yet.</span>}
        {l.status !== "draft" && (
          <a href={listingUrl(l)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-sm font-bold">
            <ExternalLink className="size-4" aria-hidden /> View on easystay.in<span className="sr-only"> (new tab)</span>
          </a>
        )}
      </div>
      {blocked && <p className="mt-2 text-sm text-muted-2">Blocked: {l.adminBlockReason}. Unblock it from the listing’s page before bringing it back.</p>}
      <Note error={act.error} done={act.done} />
    </Panel>
  );
}

function Delete({ id }: { id: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <Panel icon={Trash2} title="Delete">
      <p className="max-w-[62ch] text-sm text-muted-2">
        Removes the listing, its photos and its page for good; ratings on it are no longer shown. To take it down but keep it, block it instead: the owner is told why and can fix it.
      </p>
      <Field label="Reason" hint="Kept in the audit log." className="mt-3 max-w-xl">
        <input className={field} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="mt-3">
        <ConfirmButton
          confirmText="Yes, delete permanently"
          disabled={act.busy || !reason.trim()}
          onConfirm={() =>
            void act.run(async () => {
              await adminFetch(api(id), { method: "DELETE", body: { reason } });
              router.push("/listings");
            }, "Deleted.")
          }
        >
          Delete listing
        </ConfirmButton>
      </div>
      <Note error={act.error} />
    </Panel>
  );
}

/** Shows the listing first in its locality for a while, whatever the owner's plan. Super admins only. */
function Featured({ d }: { d: AdminListingEdit }) {
  const [until, setUntil] = useState(d.featuredUntil);
  const act = useAction();
  const set = (days: number) =>
    act.run(async () => setUntil((await adminFetch<{ featuredUntil: number | null }>(api(d.editable.id, "feature"), { method: "POST", body: { days } })).featuredUntil), days ? `Featured for ${days} days.` : "The team’s featuring has ended. Time the owner bought, if any, still runs.");
  return (
    <Panel icon={Sparkles} title="Featured" right={until ? <Pill tone="amber">Until {dateIN(until)}</Pill> : <Pill>Not featured</Pill>}>
      <p className="mb-3 max-w-[70ch] text-sm text-muted-2">
        A featured listing shows first in its locality with a Featured tag. Owners on Premium feature one of their own for 7 days; here it can be given to any listing that is online.
      </p>
      {d.canFeature ? (
        <div className="flex flex-wrap items-center gap-2">
          {[7, 14, 30].map((days) => (
            <Button key={days} size="sm" variant="neutral" disabled={act.busy} onClick={() => void set(days)}>
              {until ? `Reset to ${days} days` : `Feature for ${days} days`}
            </Button>
          ))}
          {until && <ConfirmButton confirmText="Yes, stop featuring" disabled={act.busy} onConfirm={() => void set(0)}>Stop featuring</ConfirmButton>}
        </div>
      ) : (
        <p className="text-sm text-muted-2">Only a super admin can feature a listing.</p>
      )}
      <Note error={act.error} done={act.done} />
    </Panel>
  );
}

/** Edits, pauses or deletes any owner's listing. */
export default function EditListing() {
  const { id } = useParams<{ id: string }>();
  // `fresh`: the form below copies the listing into its own state once, so it starts only from an
  // answer asked for after this page opened, never from one kept from before the last save.
  const { data: loaded, error, loading, reload } = useAdminGet<AdminListingEdit>(api(id), { fresh: true });
  const [changed, setChanged] = useState<AdminListingEdit | null>(null);
  const d = changed ?? loaded;
  const backend = useMemo(() => (loaded ? backendFor(loaded) : null), [loaded]);
  return (
    <>
      <PageHeader title={d?.editable.input.title || "Listing"} description="Change a listing for its owner. Every change is kept in the audit log." />
      <Link href={back(id)} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        Back to the listing
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this listing: {error}</ErrorCallout>}
      {loading && !d ? (
        <ListSkeleton rows={2} />
      ) : (
        d && backend && (d.locked ? (
          <>
          <Featured d={d} />
          <Panel icon={Wrench} title="Changed somewhere else">
            <p className="max-w-[70ch] text-sm text-muted-2">{d.locked}</p>
            {d.manageHref && (
              <Link href={d.manageHref} className="mt-3 inline-flex items-center gap-1 text-sm font-bold">
                {d.manageHref.startsWith("/field") ? "Open it under Add properties" : "Edit the property’s rooms and tenants"}
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            )}
          </Panel>
          </>
        ) : (
          <>
            <Featured d={d} />
            <div className="mb-4 grid items-start gap-x-4 lg:grid-cols-2">
              <Status d={d} onDone={setChanged} />
              <Delete id={id} />
            </div>
            <ListingForm key={id} existing={d.editable} contactPhone={d.owner.phone} backend={backend} />
          </>
        ))
      )}
    </>
  );
}
