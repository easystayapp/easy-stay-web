"use client";

import { ArrowLeft, BadgeCheck, Building2, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { FIELD, PhoneLink, buildingBackend, fieldBackend, newListingHref, ownerHref } from "@/components/admin/field/parts";
import { qrHref, withQr } from "@/components/admin/qr/parts";
import { Select } from "@/components/admin/select";
import { EmptyState, ErrorCallout, Field, ListSkeleton, PageHeader, Panel, Segmented, useAdminGet } from "@/components/admin/ui";
import { ListingForm } from "@/components/manage/listing-form";
import { ButtonLink } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import { parseQrCode } from "@/lib/domain/qr";
import type { PropertyInput } from "@/lib/domain/validation";
import type { FieldDashboard, FieldOwnerRow } from "@/types/api";

type Kept = { kept: PropertyInput | null; keep: (input: PropertyInput) => void; qr: string | null };

const WAYS = [["PG", "PG with rooms"], ["FLATS", "Building with flats or rooms"], ["single", "One listing only"]] as const;
type Way = (typeof WAYS)[number][0];
const WAY_NOTE: Record<Way, string> = {
  PG: "A PG or hostel. Enter its details once, then add its floors, rooms and the beds free in each.",
  FLATS: "A building with several flats or rooms to let. Enter its details once, then add each flat or room floor by floor.",
  single: "One room, flat or hotel room with nothing else in the same place. It is published in one step.",
};

/** A property with rooms: its shared details now, its floors and rooms on the next screen. */
function BuildingForm({ owner, kind, kept, keep, qr }: { owner: FieldOwnerRow; kind: "PG" | "FLATS" } & Kept) {
  const backend = useMemo(() => withQr(buildingBackend(owner, kind), "building", qr), [owner, kind, qr]);
  return <ListingForm existing={null} contactPhone={owner.phone} backend={backend} shared={{ id: null, type: kind === "PG" ? "pg" : "flat", saveLabel: qr ? "Save and assign QR code" : "Save and add rooms" }} initial={kept} onInput={keep} />;
}

function Form({ owner, qr }: { owner: FieldOwnerRow; qr: string | null }) {
  const [way, setWay] = useState<Way>("PG");
  // What has been typed so far, so choosing another kind starts its form from it instead of from empty.
  const [kept, keep] = useState<PropertyInput | null>(null);
  return (
    <>
      <Panel icon={Building2} title="What are you adding?">
        <Segmented label="What are you adding" options={WAYS} value={way} onChange={setWay} />
        <p className="mt-2 max-w-[70ch] text-sm text-muted-2">{WAY_NOTE[way]} You can change this while filling the form: what you typed is kept.</p>
      </Panel>
      {way === "single" ? <SingleForm owner={owner} kept={kept} keep={keep} qr={qr} /> : <BuildingForm key={way} owner={owner} kind={way} kept={kept} keep={keep} qr={qr} />}
    </>
  );
}

function SingleForm({ owner, kept, keep, qr }: { owner: FieldOwnerRow } & Kept) {
  const [verified, setVerified] = useState(true);
  const backend = useMemo(() => withQr(fieldBackend(owner, verified), "listing", qr), [owner, verified, qr]);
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
      <ListingForm existing={null} contactPhone={owner.phone} backend={backend} initial={kept} onInput={keep} />
    </>
  );
}

function Body() {
  const sp = useSearchParams();
  const router = useRouter();
  const ownerId = sp.get("owner") ?? "";
  const qr = parseQrCode(sp.get("qr") ?? "");
  const { data, error, loading } = useAdminGet<FieldDashboard>("/field");
  const open = (data?.owners ?? []).filter((o) => !o.linkedUid);
  const owner = open.find((o) => o.id === ownerId);
  if (error) return <ErrorCallout>Couldn’t load the owners: {error}</ErrorCallout>;
  // Just after "Add owner" the kept list doesn't have them yet: wait for the fresh one before saying they're missing.
  if (loading && (!data || (ownerId && !owner) || open.length === 0)) return <ListSkeleton rows={2} />;
  if (owner) return <Form key={owner.id} owner={owner} qr={qr} />;
  if (open.length === 0) {
    return (
      <>
        <EmptyState title="Add the owner first">A property is added for an owner: their name and the number seekers should call.</EmptyState>
        <p className="mt-4 text-center">
          <ButtonLink href={qr ? qrHref(qr) : FIELD} size="sm">Add an owner</ButtonLink>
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
          onChange={(id) => id && router.replace(newListingHref(id, qr))}
          options={open.map((o) => [o.id, `${o.name} · ${formatPhone(o.phone)}`] as const)}
        />
      </Field>
      <p className="mt-3 text-sm text-muted-2">
        Not in the list? <Link href={qr ? qrHref(qr) : FIELD} className="font-bold">Add the owner</Link> first.
      </p>
    </Panel>
  );
}

/** Adds a property for an owner the team called or visited. It goes live as soon as it is published. */
function NewFieldListing() {
  const sp = useSearchParams();
  const ownerId = sp.get("owner");
  const qr = parseQrCode(sp.get("qr") ?? "");
  return (
    <>
      <PageHeader title="Add a property" description="For an owner you called or visited. It goes live when you publish it, for 15 days at a time." />
      <Link href={qr ? qrHref(qr) : ownerId ? ownerHref(ownerId) : FIELD} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {qr ? `QR code ${qr}` : ownerId ? "Back to the owner" : "Add properties"}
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
