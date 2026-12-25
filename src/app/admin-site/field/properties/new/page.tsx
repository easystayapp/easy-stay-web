"use client";

import { ArrowLeft, BadgeCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { FIELD, PhoneLink, fieldBackend, newListingHref, ownerHref } from "@/components/admin/field/parts";
import { Select } from "@/components/admin/select";
import { EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, Panel, useAdminGet } from "@/components/admin/ui";
import { ListingForm } from "@/components/manage/listing-form";
import { ButtonLink } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import type { FieldDashboard, FieldOwnerRow } from "@/types/api";

function Form({ owner }: { owner: FieldOwnerRow }) {
  const [verified, setVerified] = useState(true);
  const backend = useMemo(() => fieldBackend(owner, verified), [owner, verified]);
  return (
    <>
      <Panel icon={UserRound} title={`For ${owner.name}`} right={<PhoneLink phone={owner.phone} />}>
        <label className="flex cursor-pointer gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          <span>
            <span className="flex items-center gap-1 font-bold">
              Verified by EasyStay <BadgeCheck className="size-4 fill-ok text-white" aria-hidden />
            </span>
            <span className="block max-w-[65ch] text-muted-2">
              Tick it when you visited the place or confirmed it with the owner on a call. Seekers see a green tick beside its name. Leave it off if you could not confirm.
            </span>
          </span>
        </label>
      </Panel>
      <ListingForm existing={null} contactPhone={owner.phone} backend={backend} />
    </>
  );
}

function Body() {
  const sp = useSearchParams();
  const router = useRouter();
  const ownerId = sp.get("owner") ?? "";
  const { data, error, loading } = useAdminGet<FieldDashboard>("/field");
  const open = (data?.owners ?? []).filter((o) => !o.linkedUid);
  const owner = open.find((o) => o.id === ownerId);
  if (error) return <ErrorCallout>Couldn’t load the owners: {error}</ErrorCallout>;
  if (loading && !data) return <ListSkeleton rows={2} />;
  if (owner) return <Form key={owner.id} owner={owner} />;
  if (open.length === 0) {
    return (
      <>
        <EmptyState title="Add the owner first">A property is added for an owner: their name and the number seekers should call.</EmptyState>
        <p className="mt-4 text-center">
          <ButtonLink href={FIELD} size="sm">Add an owner</ButtonLink>
        </p>
      </>
    );
  }
  return (
    <Panel icon={UserRound} title="Whose property is it?">
      {ownerId && <p className="mb-3 text-sm font-semibold text-brand-dark">That owner now manages their own listings, or is no longer in the list. Choose another.</p>}
      <Field label="Owner" className="max-w-md">
        <Select
          value=""
          placeholder="Choose an owner"
          onChange={(id) => id && router.replace(newListingHref(id))}
          options={open.map((o) => [o.id, `${o.name} · ${formatPhone(o.phone)}`] as const)}
        />
      </Field>
      <p className="mt-3 text-sm text-muted-2">
        Not in the list? <Link href={FIELD} className="font-bold">Add the owner</Link> first.
      </p>
    </Panel>
  );
}

/** Adds a property for an owner the team called or visited. It goes live as soon as it is published. */
function NewFieldListing() {
  const sp = useSearchParams();
  const ownerId = sp.get("owner");
  return (
    <>
      <PageHeader title="Add a property" description="For an owner you called or visited. It goes live when you publish it, for 15 days at a time." />
      <Link href={ownerId ? ownerHref(ownerId) : FIELD} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {ownerId ? "Back to the owner" : "Add properties"}
      </Link>
      <Body />
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <NewFieldListing />
    </Suspense>
  );
}
