"use client";

import { ArrowLeft, BadgeCheck, Building2, UserRound } from "lucide-react";
import Link from "@/components/ui/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { FIELD, PhoneLink, buildingBackend, fieldBackend, newListingHref, ownerHref } from "@/components/admin/field/parts";
import { qrHref, withQr } from "@/components/admin/qr/parts";
import { Select } from "@/components/admin/select";
import { tickNoteProblem } from "@/components/admin/tick-note";
import { TickNoteField } from "@/components/admin/tick-note-field";
import { EmptyState, ErrorCallout, Field, ListSkeleton, Notice, PageHeader, Panel, Segmented, useAdminGet } from "@/components/admin/ui";
import { ListingForm, type ListingFormBackend } from "@/components/manage/listing-form";
import { ButtonLink } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import { parseQrCode } from "@/lib/domain/qr";
import type { PropertyInput } from "@/lib/domain/validation";
import type { FieldDashboard, FieldOwnerDetail, FieldOwnerRow } from "@/types/api";

/** `saved`: the property was made, so what was typed is no longer a draft to keep. */
type Kept = { kept: PropertyInput | null; keep: (input: PropertyInput) => void; qr: string | null; saved: () => void };

const WAYS = [["PG", "PG with rooms"], ["FLATS", "Building with flats or rooms"], ["single", "One listing only"]] as const;
type Way = (typeof WAYS)[number][0];
const WAY_NOTE: Record<Way, string> = {
  PG: "A PG or hostel. Enter its details once, then add its floors, rooms and the beds free in each.",
  FLATS: "A building with several flats or rooms to let. Enter its details once, then add each flat or room floor by floor.",
  single: "One room, flat or hotel room with nothing else in the same place. It is published in one step.",
};

/**
 * What is typed is kept in this tab (sessionStorage) per owner: a phone on poor signal reloads the
 * page, or drops it from memory behind the camera, and the form comes back as it was. It goes when
 * the property is saved, on "Start again", or with the tab.
 */
const DRAFT = "easystay-admin:field-draft:";
type Draft = { way: Way; input: PropertyInput };
function readDraft(key: string): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    return d && typeof d.input === "object" && d.input !== null && WAYS.some(([w]) => w === d.way) ? (d as Draft) : null;
  } catch {
    return null; // storage switched off, or not ours: start empty
  }
}
function writeDraft(key: string, draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // Full or switched off: the form still works, it just isn't kept.
  }
}
/** What was typed, leaving out the kind and size: choosing another kind of property changes those by itself. */
const typedIn = (input: PropertyInput) => JSON.stringify({ ...input, type: null, sharing: null });

/** The form's backend, telling the page when the property has been made. */
const onCreate = (backend: ListingFormBackend, saved: () => void): ListingFormBackend => ({
  ...backend,
  create: async (input, publish) => {
    const made = await backend.create(input, publish);
    saved();
    return made;
  },
});

/** A property with rooms: its shared details now, its floors and rooms on the next screen. */
function BuildingForm({ owner, kind, kept, keep, qr, saved }: { owner: FieldOwnerRow; kind: "PG" | "FLATS" } & Kept) {
  const backend = useMemo(() => onCreate(withQr(buildingBackend(owner, kind), "building", qr), saved), [owner, kind, qr, saved]);
  return <ListingForm existing={null} contactPhone={owner.phone} backend={backend} shared={{ id: null, type: kind === "PG" ? "pg" : "flat", saveLabel: qr ? "Save and assign QR code" : "Save and add rooms" }} initial={kept} onInput={keep} />;
}

function Form({ owner, qr }: { owner: FieldOwnerRow; qr: string | null }) {
  const draftKey = `${DRAFT}${owner.id}`;
  // Read once, when the form opens (it only ever renders in the browser, after the owner has loaded).
  const [restored] = useState(() => readDraft(draftKey));
  const [fromDraft, setFromDraft] = useState(restored !== null);
  const [way, setWay] = useState<Way>(restored?.way ?? "PG");
  // What has been typed so far, so choosing another kind starts its form from it instead of from empty.
  const [kept, setKept] = useState<PropertyInput | null>(restored?.input ?? null);
  /** Bumped by "Start again": the forms are keyed by it, so they open empty. */
  const [round, setRound] = useState(0);
  /** The empty form as it first reported itself: nothing is kept until what is typed differs from it. */
  const pristine = useRef<string | null>(null);
  const done = useRef(false);
  const keep = useCallback((input: PropertyInput) => setKept(input), []);
  useEffect(() => {
    if (done.current || !kept) return;
    if (pristine.current === null && !fromDraft) pristine.current = typedIn(kept);
    if (fromDraft || typedIn(kept) !== pristine.current) writeDraft(draftKey, { way, input: kept });
  }, [draftKey, way, kept, fromDraft]);
  const saved = useCallback(() => {
    done.current = true;
    writeDraft(draftKey, null);
  }, [draftKey]);
  const startAgain = () => {
    writeDraft(draftKey, null);
    pristine.current = null;
    setFromDraft(false);
    setKept(null);
    setRound((n) => n + 1);
  };
  return (
    <>
      {fromDraft && (
        <Notice>
          This is what you had typed for {owner.name} before the page closed. Photos that were still uploading need adding again.{" "}
          <button type="button" onClick={startAgain} className="font-bold underline underline-offset-2">Start again from empty</button>
        </Notice>
      )}
      <Panel icon={Building2} title="What are you adding?">
        <Segmented label="What are you adding" options={WAYS} value={way} onChange={setWay} />
        <p className="mt-2 max-w-[70ch] text-sm text-muted-2">{WAY_NOTE[way]} You can change this while filling the form: what you typed is kept.</p>
      </Panel>
      {way === "single" ? (
        <SingleForm key={`single:${round}`} owner={owner} kept={kept} keep={keep} qr={qr} saved={saved} />
      ) : (
        <BuildingForm key={`${way}:${round}`} owner={owner} kind={way} kept={kept} keep={keep} qr={qr} saved={saved} />
      )}
    </>
  );
}

function SingleForm({ owner, kept, keep, qr, saved }: { owner: FieldOwnerRow } & Kept) {
  // Off until someone says so: the tick tells seekers the team checked the place.
  const [verified, setVerified] = useState(false);
  // Giving the tick needs a word on how the place was confirmed: the server refuses it without one.
  const [note, setNote] = useState("");
  const [noteProblem, setNoteProblem] = useState<string | null>(null);
  const noteId = useId();
  const backend = useMemo(() => {
    const made = onCreate(withQr(fieldBackend(owner, verified ? note : null), "listing", qr), saved);
    const create: ListingFormBackend["create"] = async (input, publish) => {
      try {
        return await made.create(input, publish);
      } catch (e) {
        // The form says why by its buttons; the note's own box, further up the page, says it too and takes the cursor.
        const problem = tickNoteProblem(e);
        if (problem) {
          setNoteProblem(problem);
          document.getElementById(noteId)?.focus();
        }
        throw e;
      }
    };
    return { ...made, create };
  }, [owner, verified, note, noteId, qr, saved]);
  return (
    <>
      <Panel icon={UserRound} title={`For ${owner.name}`} right={<PhoneLink phone={owner.phone} />}>
        <label className="flex cursor-pointer gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={verified}
            onChange={(e) => {
              setVerified(e.target.checked);
              setNoteProblem(null);
            }}
          />
          <span>
            <span className="flex items-center gap-1 font-bold">
              Verified by EasyStay <BadgeCheck className="size-4 fill-ok text-white" aria-hidden />
            </span>
            <span className="block max-w-[65ch] text-muted-2">
              Tick it when you visited the place or confirmed it with the owner on a call. Seekers see a green tick beside its name. Leave it off if you could not confirm.
            </span>
          </span>
        </label>
        {verified && (
          <TickNoteField
            id={noteId}
            className="mt-3 max-w-xl"
            value={note}
            onChange={(v) => {
              setNote(v);
              setNoteProblem(null);
            }}
            error={noteProblem}
          />
        )}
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
  // With an owner in the address, that owner alone is asked for: the whole Add properties dashboard is
  // a lot to pull over a phone's connection to read one name and number. The list of owners is only
  // loaded to choose from, when there is no owner yet or the one named can't take a property.
  const one = useAdminGet<FieldOwnerDetail>(ownerId ? `/field/owners/${encodeURIComponent(ownerId)}` : null, { keepPrevious: false });
  const named = one.data?.owner.id === ownerId ? one.data.owner : null;
  const owner = named && !named.linkedUid ? named : null;
  const choosing = !ownerId || (!!named && !owner) || (!named && !!one.error);
  const { data, error, loading, reload } = useAdminGet<FieldDashboard>(choosing ? "/field" : null);
  const open = (data?.owners ?? []).filter((o) => !o.linkedUid);
  if (owner) return <Form key={owner.id} owner={owner} qr={qr} />;
  if (!choosing) return <ListSkeleton rows={2} />;
  // The owner in the address couldn't be read (no connection, or removed): say so, and still offer the others.
  const unread = ownerId && !named && one.error ? <ErrorCallout onRetry={() => void one.reload()}>Couldn’t open that owner: {one.error}</ErrorCallout> : null;
  if (error) return <>{unread}<ErrorCallout onRetry={() => void reload()}>Couldn’t load the owners: {error}</ErrorCallout></>;
  if (loading && (!data || open.length === 0)) return <>{unread}<ListSkeleton rows={2} /></>;
  if (open.length === 0) {
    return (
      <>
        {unread}
        <EmptyState title="Add the owner first">A property is added for an owner: their name and the number seekers should call.</EmptyState>
        <p className="mt-4 text-center">
          <ButtonLink href={qr ? qrHref(qr) : FIELD} size="sm">Add an owner</ButtonLink>
        </p>
      </>
    );
  }
  return (
    <>
    {unread}
    <Panel icon={UserRound} title="Whose property is it?">
      {named && <p className="mb-3 text-sm font-semibold text-brand-dark">{named.name} now manages their own listings. Choose another owner.</p>}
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
    </>
  );
}

/** Adds a property for an owner the team called or visited. It goes live as soon as it is published. */
function NewFieldListing() {
  const sp = useSearchParams();
  const ownerId = sp.get("owner");
  const qr = parseQrCode(sp.get("qr") ?? "");
  return (
    <>
      <PageHeader title="Add a property" description="For an owner you called or visited. It goes live when you publish it, and stays online until it is taken off." />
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
