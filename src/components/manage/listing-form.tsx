"use client";

import { Camera, Check, Eye, ListChecks, LocateFixed, MapPin, Megaphone, PhoneCall, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, ErrorCallout, Field, Pill, Segmented, field } from "@/components/admin/ui";
import { ListingPreviewCard, LiveWindowNote } from "@/components/owner/listing-preview";
import { PhotoUploader } from "@/components/owner/photo-uploader";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useCatalog } from "@/hooks/use-catalog";
import { useCity } from "@/hooks/use-city";
import { useToast } from "@/hooks/use-toast";
import { api, errorMessage } from "@/lib/client/api";
import {
  AMENITY_LABEL,
  ELECTRICITY_LABEL,
  FURNISHING_LABEL,
  GENDER_LABEL,
  MAX_PHOTOS,
  MIN_PHOTOS,
  PROPERTY_TYPE_LABEL,
  SHARING_BY_TYPE,
  SHARING_FIELD_LABEL,
  SHARING_LABEL,
} from "@/lib/domain/catalog";
import { formatPhone } from "@/lib/domain/format";
import { AMENITIES, ELECTRICITY_BILLING, FURNISHINGS, GENDERS, PROPERTY_TYPES, type Photo, type PropertyType } from "@/lib/domain/types";
import { type FieldErrors, type PropertyInput, type ValidationMode, checkPropertyInput, emptyPropertyInput } from "@/lib/domain/validation";
import type { EditableProperty } from "@/types/api";
import { type ChecklistStep, ChecklistSteps, Chip, FormCard, SuggestInput } from "./building-form";
import { ListingStatusPill } from "./listing-ui";
import { PhoneField, Problem, RupeeField, rupees } from "./ui";
import { useUnsavedGuard } from "./use-unsaved-guard";
import { Dictation } from "@/components/ui/voice-button";
import { DatePicker } from "@/components/ui/date-picker";
import { WhatsAppLabel } from "@/components/ui/whatsapp-icon";

const LISTINGS = "/manage/listings";

/**
 * Where the form saves to. The owner's own listings by default; the admin console passes one that
 * adds listings for an owner the team reached by phone.
 */
export interface ListingFormBackend {
  /** The list to go back to: Cancel, and after a save or a delete. */
  listHref: string;
  /** False: a new listing is published in one step, and there is no "save as draft". */
  drafts: boolean;
  create(input: PropertyInput, publish: boolean): Promise<{ id: string }>;
  update(id: string, input: PropertyInput): Promise<unknown>;
  publish(id: string): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  /** Where to go once a listing is live. */
  publishedHref(id: string): string;
  upload?: (file: File) => Promise<Photo>;
  /** True: the form has no delete section (the screen around it deletes, with a reason). */
  noDelete?: boolean;
  /** Replaces the note about the owner's own contact number. */
  contactNote?: React.ReactNode;
}

const OWNER_BACKEND: ListingFormBackend = {
  listHref: LISTINGS,
  drafts: true,
  create: (input, publish) => api.createProperty(input, publish),
  update: (id, input) => api.updateProperty(id, input),
  publish: (id) => api.listingAction(id, "publish"),
  remove: (id) => api.deleteProperty(id),
  publishedHref: (id) => `${LISTINGS}/${id}/published`,
};
/**
 * The form for a property that has rooms: only what all its rooms share (name, who it is for,
 * place, photos, what's included). Each room's size, rent and deposit are set on the room.
 */
export interface SharedDetails {
  /** The property being edited; null adds one. */
  id: string | null;
  /** Its details now, when editing. */
  input?: PropertyInput;
  /** "pg" for a PG, "flat" for a building of flats. */
  type: PropertyType;
  saveLabel: string;
}

const MAX_TITLE = 80;
const MAX_DESCRIPTION = 1500;

/** What a listing needs before it can go live, in the order the form asks for it. */
function checklist(input: PropertyInput, shared: boolean): ChecklistStep[] {
  const e = checkPropertyInput(input, "publish").errors;
  const place = !(e.city || e.locality || e.address);
  return [
    ...(shared ? [] : [{ id: "listing-basics", label: "Monthly rent", done: !e.rent, note: e.rent ? "Needed" : `${rupees(input.rent ?? 0)} a month` }]),
    { id: "listing-basics", label: "Property name", done: !e.title, note: e.title ? "Needed" : input.title.trim() },
    { id: "listing-location", label: "Location", done: place, note: place ? `${input.locality}, ${input.city}` : "City, locality, and an address or a pin" },
    { id: "listing-photos", label: "Photos", done: !e.photos, note: e.photos ? `${input.photos.length} of ${MIN_PHOTOS} needed` : `${input.photos.length} added` },
  ];
}

/**
 * A listing on EasyStay that isn't a room of a managed property: a PG, room, flat or hotel room the
 * owner only advertises. One form adds it (as a draft, or published straight away) and edits it.
 */
export function ListingForm({
  existing,
  contactPhone,
  backend = OWNER_BACKEND,
  shared,
  initial,
  onInput,
}: {
  existing: EditableProperty | null;
  contactPhone: string;
  backend?: ListingFormBackend;
  /** Set for a property with rooms: the form asks only for what its rooms share. */
  shared?: SharedDetails;
  /**
   * For a new listing whose form may be swapped for another (the team's "what are you adding?"):
   * `onInput` reports what is typed, and `initial` starts the next form from it, so nothing is lost.
   */
  initial?: PropertyInput | null;
  onInput?: (input: PropertyInput) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const { city } = useCity();
  const { cities } = useCatalog();
  const [input, setInput] = useState<PropertyInput>(
    () =>
      existing?.input ??
      shared?.input ??
      // Carried over from the form this one replaced; a property with rooms fixes the kind, and the sharing follows it.
      (initial ? (shared && initial.type !== shared.type ? { ...initial, type: shared.type, sharing: SHARING_BY_TYPE[shared.type][0] } : initial) : null) ??
      (shared ? { ...emptyPropertyInput(city), type: shared.type, sharing: SHARING_BY_TYPE[shared.type][0] } : emptyPropertyInput(city)),
  );
  useEffect(() => {
    onInput?.(input);
  }, [input, onInput]);
  // What the form held when it opened: anything else is unsaved. A form that took over another's
  // input (`initial`) counts whatever was carried over as unsaved too.
  const [baseline] = useState(() => JSON.stringify(initial ? { ...emptyPropertyInput(city), type: input.type, sharing: input.sharing } : input));
  /** Saved or deleted, and on the way to the next page: nothing is left to lose. */
  const [left, setLeft] = useState(false);
  const { confirmLeave } = useUnsavedGuard(!left && JSON.stringify(input) !== baseline);
  const [checked, setChecked] = useState<ValidationMode | null>(null);
  /** Why the last save, publish or delete didn't go through: kept on the page until the next try. */
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "publish" | "delete" | null>(null);
  const [otherWhatsapp, setOtherWhatsapp] = useState(!!existing?.input.whatsapp);
  const [locating, setLocating] = useState(false);
  // Counts refused saves: each one moves focus to the first field that needs fixing.
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (attempt === 0) return;
    const bad = form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]');
    bad?.focus({ preventScroll: true });
    (bad ?? form.current?.querySelector<HTMLElement>('[role="alert"]'))?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [attempt]);

  // A new listing and a draft are saved as drafts until they are published; a published one must stay publishable.
  const draft = backend.drafts && (!existing || existing.status === "draft");
  // Without drafts, a new listing goes live with the one save.
  const direct = !backend.drafts && !existing;
  /** Not live yet: show what it still needs. */
  const pending = draft || direct;
  const blocked = existing?.adminBlockReason ?? null;
  const set = (patch: Partial<PropertyInput>) => setInput((i) => ({ ...i, ...patch }));
  // A room's rent is its own: a stand-in lets the shared details be checked by the same rules.
  const probe = shared ? { ...input, rent: 1000, deposit: null, availableFrom: null, whatsapp: "" } : input;
  const errors: FieldErrors = checked ? checkPropertyInput(probe, checked).errors : {};

  const labels = cities.map((c) => c.label);
  // Keep a listing's current city selectable even if it's no longer offered.
  const cityOptions = !input.city || labels.includes(input.city) ? labels : [input.city, ...labels];
  const localities = cities.find((c) => c.label === input.city)?.localities ?? [];
  const steps = checklist(probe, !!shared);
  const stepsDone = steps.filter((s) => s.done).length;
  const publishable = draft && !blocked;
  const saveLabel = shared ? shared.saveLabel : direct ? "Publish property" : !draft ? "Save changes" : existing ? "Save draft" : "Save as draft";
  const errorCount = Object.keys(errors).length;
  const fixNote = errorCount === 0 ? null : errorCount === 1 ? "1 detail needs fixing first." : `${errorCount} details need fixing first.`;
  /** What the bar by the buttons says when something is wrong: what to fix, or why the last try failed. */
  const barNote = fixNote ?? failure;

  const valid = (mode: ValidationMode) => {
    if (Object.keys(checkPropertyInput(probe, mode).errors).length === 0) return true;
    setChecked(mode);
    setAttempt((n) => n + 1);
    return false;
  };

  const save = async (publish: boolean) => {
    if (!valid(publish || !draft ? "publish" : "draft")) return;
    setBusy(publish ? "publish" : "save");
    setFailure(null);
    try {
      let id = existing?.id;
      if (existing) {
        await backend.update(existing.id, input);
        if (publish) await backend.publish(existing.id);
      } else if (shared?.id) {
        id = shared.id;
        await backend.update(shared.id, probe);
      } else {
        id = (await backend.create(probe, publish)).id;
      }
      setLeft(true);
      if (publish) return router.push(backend.publishedHref(id!));
      toast(existing && !draft ? "Changes saved" : "Saved as draft");
      router.push(backend.listHref);
    } catch (e) {
      // Kept on the page, by the buttons: the reason may be long, and the form is still here to fix.
      setFailure(errorMessage(e));
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setBusy("delete");
    setFailure(null);
    try {
      await backend.remove(existing.id);
      setLeft(true);
      toast("Listing deleted");
      router.push(backend.listHref);
    } catch (e) {
      setFailure(errorMessage(e));
      setBusy(null);
    }
  };

  const pin = () => {
    if (!navigator.geolocation) return toast("Location isn't available on this device.", "error");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        set({ geo: { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) } });
        setLocating(false);
      },
      () => {
        toast("Couldn't get your location. Allow location access and try again.", "error");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <form
      ref={form}
      className="@container"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save(direct);
      }}
    >
     <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="min-w-0 space-y-4">
        {blocked && <ErrorCallout>Blocked by EasyStay: {blocked}. You can still edit it, but it stays hidden from seekers.</ErrorCallout>}

        <FormCard id="listing-basics" title="The basics" icon={Megaphone} right={existing ? <ListingStatusPill status={existing.status} blocked={!!blocked} /> : undefined}>
          {!shared && (
          <>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-ink">Property type</span>
            <Segmented
              label="Property type"
              options={PROPERTY_TYPES.map((t) => [t, PROPERTY_TYPE_LABEL[t]] as const)}
              value={input.type}
              onChange={(type) => set({ type, sharing: SHARING_BY_TYPE[type][0] })}
            />
          </div>
          <Field label={SHARING_FIELD_LABEL[input.type]}>
            <Select value={input.sharing} onChange={(sharing) => set({ sharing })} options={SHARING_BY_TYPE[input.type].map((s) => [s, SHARING_LABEL[s]] as const)} aria-invalid={!!errors.sharing || undefined} />
            <Problem>{errors.sharing}</Problem>
          </Field>
          <Field label="Monthly rent" hint={input.type === "pg" ? "Per bed, per month." : "Per month."}>
            <RupeeField value={input.rent} onChange={(rent) => set({ rent })} placeholder="8,000" invalid={!!errors.rent} />
            <Problem>{errors.rent}</Problem>
          </Field>
          </>
          )}
          <Field label="Property name" hint={`What seekers see in search. ${input.title.length} of ${MAX_TITLE} characters.`} className="sm:col-span-2">
            <input className={field} maxLength={MAX_TITLE} placeholder="e.g. Sri Sai Men’s PG, Madhapur" value={input.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={!!errors.title || undefined} />
            <Problem>{errors.title}</Problem>
          </Field>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-ink">Available for</span>
            <Segmented label="Available for" options={GENDERS.map((g) => [g, GENDER_LABEL[g]] as const)} value={input.availableFor} onChange={(availableFor) => set({ availableFor })} />
            <Problem>{errors.availableFor}</Problem>
          </div>
        </FormCard>

        <FormCard id="listing-location" title="Location" icon={MapPin} className="relative z-10">
          <Field label="City">
            <Select placeholder="Choose a city" value={input.city} onChange={(city) => set({ city })} options={cityOptions.map((c) => [c, c] as const)} aria-invalid={!!errors.city || undefined} />
            <Problem>{errors.city}</Problem>
          </Field>
          <div>
            <label htmlFor="listing-locality" className="mb-1 block text-xs font-bold text-ink">Locality</label>
            <SuggestInput
              id="listing-locality"
              maxLength={60}
              disabled={!input.city}
              placeholder={input.city ? `e.g. ${localities[0] ?? "Madhapur"}` : "Choose the city first"}
              value={input.locality}
              onChange={(locality) => set({ locality })}
              options={localities}
              invalid={!!errors.locality && !!input.city}
            />
            <Problem>{input.city ? errors.locality : undefined}</Problem>
          </div>
          <Field label="Address" hint="Add the address, or pin the map, or both. A pin lets seekers sort by distance." className="sm:col-span-2">
            <input className={field} maxLength={200} placeholder="House no., street, landmark" value={input.address} onChange={(e) => set({ address: e.target.value })} aria-invalid={!!errors.address || undefined} />
            <Problem>{errors.address}</Problem>
          </Field>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button size="sm" variant="neutral" loading={locating} onClick={pin}>
              {!locating && (input.geo ? <LocateFixed aria-hidden /> : <MapPin aria-hidden />)}
              {input.geo ? "Pin again from here" : "Pin my current location"}
            </Button>
            {input.geo && (
              <>
                <span className="flex items-center gap-1 text-sm font-semibold text-ok">
                  <Check className="size-4" aria-hidden /> Pinned at {input.geo.lat.toFixed(4)}, {input.geo.lng.toFixed(4)}
                </span>
                <Button size="sm" variant="ghost" onClick={() => set({ geo: null })}>Remove pin</Button>
              </>
            )}
          </div>
        </FormCard>

        <section id="listing-photos" className="admin-card scroll-mt-24 rounded-2xl">
          <CardHead
            title="Photos"
            icon={Camera}
            right={input.photos.length >= MIN_PHOTOS ? <Pill tone="green">{input.photos.length} added</Pill> : <Pill tone="amber">{input.photos.length} of {MIN_PHOTOS} needed</Pill>}
          />
          <div className="p-4">
            <p className="mb-4 text-sm text-muted-2">
              Add {MIN_PHOTOS} to {MAX_PHOTOS} clear, well-lit photos. The first one is the cover; tap the star on another to make it the cover.
            </p>
            <PhotoUploader photos={input.photos} onChange={(photos) => set({ photos })} invalid={!!errors.photos} upload={backend.upload} />
            <Problem>{errors.photos}</Problem>
          </div>
        </section>

        <FormCard id="listing-details" title="More details" icon={ListChecks} right={<span className="text-xs text-muted-2">Optional</span>}>
          {!shared && (
          <>
          <Field label="Security deposit">
            <RupeeField value={input.deposit} onChange={(deposit) => set({ deposit })} placeholder="Amount" invalid={!!errors.deposit} />
            <Problem>{errors.deposit}</Problem>
          </Field>
          <Field label="Available from" hint="Leave empty if it is available now.">
            <DatePicker className={field} value={input.availableFrom ?? ""} onChange={(v) => set({ availableFrom: v || null })} />
          </Field>
          </>
          )}
          <Field label="Furnishing">
            <Select value={input.furnishing ?? ""} onChange={(v) => set({ furnishing: v || null })} options={[["", "Not set"], ...FURNISHINGS.map((f) => [f, FURNISHING_LABEL[f]] as const)]} />
          </Field>
          <Field label="Electricity">
            <Select value={input.electricity ?? ""} onChange={(v) => set({ electricity: v || null })} options={[["", "Not set"], ...ELECTRICITY_BILLING.map((x) => [x, ELECTRICITY_LABEL[x]] as const)]} />
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-xs font-bold text-ink">What’s included</legend>
            <div className="flex flex-wrap gap-2">
              <Chip on={input.food} onClick={() => set({ food: !input.food })}>Food</Chip>
              {AMENITIES.map((a) => (
                <Chip key={a} on={input.amenities.includes(a)} onClick={() => set({ amenities: input.amenities.includes(a) ? input.amenities.filter((x) => x !== a) : [...input.amenities, a] })}>
                  {AMENITY_LABEL[a]}
                </Chip>
              ))}
            </div>
          </fieldset>
          <Field label="Description" hint={`Nearby metro or office hubs, house rules, meals: anything a seeker should know. ${input.description.length} of ${MAX_DESCRIPTION} characters.`} className="sm:col-span-2">
            <Dictation value={input.description} onChange={(description) => set({ description })} maxLength={MAX_DESCRIPTION}>
              <textarea className={`${field} h-28 resize-y py-2`} maxLength={MAX_DESCRIPTION} value={input.description} onChange={(e) => set({ description: e.target.value })} />
            </Dictation>
          </Field>
        </FormCard>

        <section id="listing-contact" className="admin-card scroll-mt-24 rounded-2xl">
          <CardHead title="Contact" icon={PhoneCall} />
          <div className="space-y-4 p-4">
            <p className="text-sm">
              <span className="block font-bold">{formatPhone(contactPhone)}</span>
              <span className="block text-muted-2">
                {backend.contactNote ?? (
                  <>
                    Your listing contact number: seekers call it{otherWhatsapp ? "" : " and WhatsApp it"} once they log in. Change it for every listing in <ButtonLink href="/manage/settings" size="xs" variant="ghost" className="inline-flex align-baseline">Owner settings</ButtonLink>
                  </>
                )}
              </span>
            </p>
            {!shared && (
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <Checkbox
                checked={otherWhatsapp}
                onCheckedChange={(v) => {
                  setOtherWhatsapp(v === true);
                  if (v !== true) set({ whatsapp: "" });
                }}
              />
              Use a different WhatsApp number for this listing
            </label>
            )}
            {!shared && otherWhatsapp && (
              <Field label={<WhatsAppLabel>WhatsApp number</WhatsAppLabel>} className="max-w-xs">
                {/* The team types an owner's number: the browser shouldn't offer their own. */}
                <PhoneField value={input.whatsapp} onChange={(whatsapp) => set({ whatsapp })} invalid={!!errors.whatsapp} autoComplete={backend === OWNER_BACKEND ? "tel-national" : "off"} />
                <Problem>{errors.whatsapp}</Problem>
              </Field>
            )}
          </div>
        </section>

        {existing && !shared && !backend.noDelete && (
          <section className="admin-card rounded-2xl">
            <CardHead title="Delete" icon={Trash2} />
            <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
              <span className="min-w-0">
                <span className="block text-sm font-bold">Delete this listing</span>
                <span className="block max-w-[60ch] text-sm text-muted-2">
                  The listing, its photos and view history are removed for good, and ratings on it are no longer shown. To hide it for a while, pause it or mark it as rented instead.
                </span>
              </span>
              <ConfirmButton confirmText="Yes, delete permanently" disabled={busy !== null} onConfirm={() => void remove()}>Delete listing</ConfirmButton>
            </div>
          </section>
        )}
      </div>

      {/* Taller than a small laptop's screen with the preview in it, so the panel scrolls on its own; the margin leaves room for the cards' shadows. */}
      <aside className="space-y-4 @4xl:sticky @4xl:top-24 @4xl:-mx-2 @4xl:max-h-[calc(100dvh-7rem)] @4xl:overflow-y-auto @4xl:px-2 @4xl:pb-4 @4xl:[scrollbar-width:thin]">
        {/* Beside the form on a wide screen: what is still needed, and the buttons always in reach. */}
        <section className={`admin-card rounded-2xl ${pending ? "" : "hidden @4xl:block"}`}>
          {pending && (
            <>
              <CardHead title={shared ? (stepsDone === steps.length ? "Ready to save" : "Before you save") : stepsDone === steps.length ? "Ready to publish" : "Before you publish"} icon={ListChecks} right={<span className="text-xs text-muted-2 tabular-nums">{stepsDone} of {steps.length}</span>} />
              <div className="px-4 pt-4">
                <div role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={stepsDone} aria-label="Listing completion" className="h-1.5 overflow-hidden rounded-full bg-ink/[0.08]">
                  <div className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 ${stepsDone === steps.length ? "bg-ok" : "bg-brand"}`} style={{ width: `${(stepsDone / steps.length) * 100}%` }} />
                </div>
              </div>
              <ChecklistSteps steps={steps} />
            </>
          )}
          <div className={`hidden space-y-2 p-4 @4xl:block ${pending ? "border-t border-ink/[0.07]" : ""}`}>
            {fixNote && <p role="alert" className="text-xs font-semibold text-brand-dark">{fixNote}</p>}
            {failure && !fixNote && <p role="alert" className="text-xs font-semibold text-brand-dark">{failure}</p>}
            {publishable && <Button size="sm" block loading={busy === "publish"} disabled={busy !== null} onClick={() => void save(true)}>Publish property</Button>}
            <div className="grid grid-cols-2 gap-2">
              <ButtonLink href={backend.listHref} size="sm" variant="ghost" block onClick={confirmLeave}>Cancel</ButtonLink>
              <Button type="submit" size="sm" block variant={publishable ? "neutral" : "primary"} loading={busy === "save"} disabled={busy !== null}>{saveLabel}</Button>
            </div>
          </div>
        </section>
        {shared ? (
          <p className="px-1 text-sm text-muted-2">Floors, rooms, beds and each room’s rent are added on the next screen.</p>
        ) : (
          <section className="admin-card rounded-2xl">
            <CardHead title="As seekers will see it" icon={Eye} />
            <div className="space-y-4 p-4">
              <ListingPreviewCard input={input} />
              {pending && <LiveWindowNote />}
            </div>
          </section>
        )}
      </aside>
     </div>

      {/* On a narrower screen the same buttons ride along the bottom. */}
      <div className="sticky bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-20 mt-4 @4xl:hidden">
        <div className="admin-float flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl p-2">
          <p className={`min-w-0 px-2 text-xs font-semibold ${barNote ? "w-full pt-1 text-brand-dark sm:w-auto sm:flex-1 sm:pt-0" : "hidden flex-1 text-muted-2 sm:block"}`} role={barNote ? "alert" : undefined}>
            {barNote ?? (pending ? (stepsDone === steps.length ? (shared ? "Ready to save." : "Ready to publish.") : `${stepsDone} of ${steps.length} done for publishing.`) : "")}
          </p>
          <span className="ml-auto flex items-center gap-2 max-[359px]:gap-1">
            <ButtonLink href={backend.listHref} size="sm" variant="ghost" className="max-[359px]:px-2" onClick={confirmLeave}>Cancel</ButtonLink>
            <Button type="submit" size="sm" variant={publishable ? "neutral" : "primary"} loading={busy === "save"} disabled={busy !== null}>{saveLabel}</Button>
            {publishable && <Button size="sm" loading={busy === "publish"} disabled={busy !== null} onClick={() => void save(true)}>Publish</Button>}
          </span>
        </div>
      </div>
    </form>
  );
}
