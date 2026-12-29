"use client";

import { ArrowLeft, BadgeCheck, ExternalLink, PartyPopper, Printer, Wrench } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { FIELD, ListingActions, PhoneLink, boardHref, fieldBackend, newListingHref, ownerHref } from "@/components/admin/field/parts";
import { ErrorCallout, ListSkeleton, Note, PageHeader, Panel, Pill, useAction, useAdminGet } from "@/components/admin/ui";
import { ListingForm } from "@/components/manage/listing-form";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { WebsiteLinkCard, listingUrl } from "@/components/manage/website-link";
import { ButtonLink } from "@/components/ui/button";
import { adminFetch, dateIN } from "@/lib/client/admin-api";
import type { FieldListingDetail } from "@/types/api";

/** The green tick on the public site, on or off. */
function VerifiedToggle({ d, onDone }: { d: FieldListingDetail; onDone: () => void }) {
  const act = useAction();
  const on = d.listing.verified;
  return (
    <div className="border-t border-ink/[0.07] pt-4">
      <label className="flex cursor-pointer gap-2.5 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={on}
          disabled={act.busy}
          onChange={(e) => {
            const verified = e.target.checked;
            void act.run(async () => {
              await adminFetch(`/properties/${encodeURIComponent(d.listing.id)}/verified`, { method: "PUT", body: { verified } });
              onDone();
            }, verified ? "Seekers now see the green tick." : "Tick removed.");
          }}
        />
        <span>
          <span className="flex items-center gap-1 font-bold">
            Verified by EasyStay <BadgeCheck className="size-4 fill-ok text-white" aria-hidden />
          </span>
          <span className="block max-w-[60ch] text-muted-2">The green tick beside its name on easystay.in. Keep it on only while you are sure the place is real and as shown.</span>
        </span>
      </label>
      <Note error={act.error} done={act.done} />
    </div>
  );
}

function Body() {
  const { id } = useParams<{ id: string }>();
  const added = useSearchParams().get("added") === "1";
  // `fresh`: the form copies the listing into its own state once, so it starts only from an answer
  // asked for after this page opened, never from one kept from before the last save.
  const { data, error, loading, reload } = useAdminGet<FieldListingDetail>(`/field/properties/${encodeURIComponent(id)}`, { fresh: true });
  const owner = data?.owner;
  // The tick has its own switch here, so the form's save leaves it alone.
  const backend = useMemo(() => (owner ? fieldBackend(owner, false) : null), [owner]);
  const l = data?.listing;
  const live = l?.status === "active" && !l.adminBlockReason;
  return (
    <>
      <PageHeader title={l?.title ?? "Property"} description="A property the team added for an owner." />
      <Link href={owner ? ownerHref(owner.id) : FIELD} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {owner ? owner.name : "Add properties"}
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this property: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && l && owner && backend && (
          <>
            {added && (
              <p role="status" className="mb-4 flex items-start gap-2.5 rounded-2xl border border-ok/20 bg-ok-bg px-4 py-3 text-sm font-semibold text-ok">
                <PartyPopper className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  It’s live on easystay.in. Print its To-Let board for the gate, and share the website link with {owner.name}.{" "}
                  <Link href={newListingHref(owner.id)} className="font-bold underline">Add another for {owner.name}</Link>
                </span>
              </p>
            )}
            <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
              <Panel
                icon={Wrench}
                title="This listing"
                right={l.handedOver ? <Pill tone="blue">With the owner</Pill> : <ListingStatusPill status={l.status} blocked={!!l.adminBlockReason} />}
              >
                <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_1fr]">
                  <dt className="text-muted-2">Owner</dt>
                  <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link href={ownerHref(owner.id)} className="font-bold">{owner.name}</Link>
                    <PhoneLink phone={owner.phone} />
                  </dd>
                  <dt className="text-muted-2">Live until</dt>
                  <dd className="tabular-nums">
                    {l.status === "active" && l.expiresAt ? (
                      <>
                        {dateIN(new Date(l.expiresAt).getTime())}
                        <span className="text-muted-2"> · {l.daysLeft === 1 ? "1 day left" : `${l.daysLeft} days left`}</span>
                      </>
                    ) : (
                      <span className="text-muted-2">Not live</span>
                    )}
                  </dd>
                  <dt className="text-muted-2">Views</dt>
                  <dd className="tabular-nums">{l.viewCount}</dd>
                </dl>
                {l.adminBlockReason && <p className="mt-3 text-sm font-semibold text-brand-dark">Blocked by EasyStay: {l.adminBlockReason}</p>}
                {l.handedOver && (
                  <p className="mt-3 max-w-[60ch] text-sm text-muted-2">
                    This listing is in {owner.name}’s own account now. They edit, pause and repost it from Manage. <Link href={`/listings?id=${encodeURIComponent(l.id)}`} className="font-bold">Open it under Listings</Link>
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <a href={listingUrl(l)} target="_blank" rel="noreferrer noopener" className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border-[1.5px] border-border bg-white px-3.5 text-[13px] font-bold text-ink no-underline hover:border-input">
                    <ExternalLink className="size-4" aria-hidden /> View on easystay.in<span className="sr-only"> (new tab)</span>
                  </a>
                  {live && (
                    <ButtonLink href={boardHref(l.id)} size="sm">
                      <Printer aria-hidden /> To-Let board
                    </ButtonLink>
                  )}
                  <ListingActions l={l} size="sm" onDone={() => void reload()} />
                </div>
                {!live && !l.handedOver && <p className="mt-2 text-xs text-muted-2">The To-Let board is for a live listing: its QR code would open a page seekers can’t use.</p>}
                <VerifiedToggle d={data} onDone={() => void reload()} />
              </Panel>
              <WebsiteLinkCard l={l} />
            </div>
            {!l.handedOver && <ListingForm key={l.id} existing={data.editable} contactPhone={owner.phone} backend={backend} />}
          </>
        )
      )}
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Body />
    </Suspense>
  );
}
