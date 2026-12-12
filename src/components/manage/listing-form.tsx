"use client";

import { Camera, Check, Eye, ListChecks, LocateFixed, MapPin, Megaphone, PhoneCall, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardHead, ConfirmButton, ErrorCallout, Field, Segmented, field } from "@/components/admin/ui";
import { ListingPreviewCard, LiveWindowNote } from "@/components/owner/listing-preview";
import { PhotoUploader } from "@/components/owner/photo-uploader";
import { Button, ButtonLink } from "@/components/ui/button";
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
import { AMENITIES, ELECTRICITY_BILLING, FURNISHINGS, GENDERS, PROPERTY_TYPES, type SharingOption } from "@/lib/domain/types";
import { type FieldErrors, type PropertyInput, type ValidationMode, checkPropertyInput, emptyPropertyInput } from "@/lib/domain/validation";
import type { EditableProperty } from "@/types/api";
import { Chip, FormCard, Problem } from "./building-form";
import { ListingStatusPill } from "./listing-ui";
import { RupeeField } from "./ui";

const LISTINGS = "/manage/listings";
const MAX_TITLE = 80;
const MAX_DESCRIPTION = 1500;

/** The card each field lives in, so a validation error can scroll to it. */
const CARD_OF: Partial<Record<keyof PropertyInput, string>> = {
  type: "listing-basics",
  sharing: "listing-basics",
  rent: "listing-basics",
  title: "listing-basics",
  availableFor: "listing-basics",
  city: "listing-location",
  locality: "listing-location",
  address: "listing-location",
  photos: "listing-photos",
  deposit: "listing-details",
  whatsapp: "listing-contact",
};
const goTo = (card: string) => document.getElementById(card)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** What a listing needs before it can go live. */
function checklist(input: PropertyInput) {
  const e = checkPropertyInput(input, "publish").errors;
  return [
    { label: "Property name", done: !e.title, card: "listing-basics" },
    { label: "Monthly rent", done: !e.rent, card: "listing-basics" },
    { label: "Location", done: !(e.city || e.locality || e.address), card: "listing-location" },
    { label: `Photos (${input.photos.length} of ${MIN_PHOTOS} or more)`, done: !e.photos, card: "listing-photos" },
  ];
}

/**
 * A listing on EasyStay that isn't a room of a managed property: a PG, room, flat or hotel room the
 * owner only advertises. One form adds it (as a draft, or published straight away) and edits it.
 */
export function ListingForm({ existing, contactPhone }: { existing: EditableProperty | null; contactPhone: string }) {
  const router = useRouter();
  const toast = useToast();
  const { city } = useCity();
  const { cities } = useCatalog();
  const [input, setInput] = useState<PropertyInput>(() => existing?.input ?? emptyPropertyInput(city));
  const [checked, setChecked] = useState<ValidationMode | null>(null);
  const [busy, setBusy] = useState<"save" | "publish" | "delete" | null>(null);
  const [otherWhatsapp, setOtherWhatsapp] = useState(!!existing?.input.whatsapp);
  const [locating, setLocating] = useState(false);

  // A new listing and a draft are saved as drafts until they are published; a published one must stay publishable.
  const draft = !existing || existing.status === "draft";
  const blocked = existing?.adminBlockReason ?? null;
  const set = (patch: Partial<PropertyInput>) => setInput((i) => ({ ...i, ...patch }));
  const errors: FieldErrors = checked ? checkPropertyInput(input, checked).errors : {};

  const labels = cities.map((c) => c.label);
  // Keep a listing's current city selectable even if it's no longer offered.
  const cityOptions = !input.city || labels.includes(input.city) ? labels : [input.city, ...labels];
  const localities = cities.find((c) => c.label === input.city)?.localities ?? [];
  const steps = checklist(input);
  const stepsDone = steps.filter((s) => s.done).length;

  const valid = (mode: ValidationMode) => {
    const [key, first] = (Object.entries(checkPropertyInput(input, mode).errors)[0] ?? []) as [keyof PropertyInput | undefined, string | undefined];
    if (!first) return true;
    setChecked(mode);
    toast(first, "error");
    goTo((key && CARD_OF[key]) ?? "listing-basics");
    return false;
  };

  const save = async (publish: boolean) => {
    if (!valid(publish || !draft ? "publish" : "draft")) return;
    setBusy(publish ? "publish" : "save");
    try {
      let id = existing?.id;
      if (existing) {
        await api.updateProperty(existing.id, input);
        if (publish) await api.listingAction(existing.id, "publish");
      } else {
        id = (await api.createProperty(input, publish)).id;
      }
      if (publish) return router.push(`${LISTINGS}/${id}/published`);
      toast(existing && !draft ? "Changes saved" : "Saved as draft");
      router.push(LISTINGS);
    } catch (e) {
      toast(errorMessage(e), "error");
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setBusy("delete");
    try {
      await api.deleteProperty(existing.id);
      toast("Listing deleted");
      router.push(LISTINGS);
    } catch (e) {
      toast(errorMessage(e), "error");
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
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <form
        className="min-w-0 space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        {blocked && <ErrorCallout>Blocked by EasyStay: {blocked}. You can still edit it, but it stays hidden from seekers.</ErrorCallout>}

        <FormCard id="listing-basics" title="The basics" icon={Megaphone} right={existing ? <ListingStatusPill status={existing.status} blocked={!!blocked} /> : undefined}>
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
            <select className={field} value={input.sharing} onChange={(e) => set({ sharing: e.target.value as SharingOption })} aria-invalid={!!errors.sharing || undefined}>
              {SHARING_BY_TYPE[input.type].map((s) => (
                <option key={s} value={s}>{SHARING_LABEL[s]}</option>
              ))}
            </select>
            <Problem>{errors.sharing}</Problem>
          </Field>
          <Field label="Monthly rent" hint={input.type === "pg" ? "Per bed, per month." : "Per month."}>
            <RupeeField value={input.rent} onChange={(rent) => set({ rent })} placeholder="8,000" />
            <Problem>{errors.rent}</Problem>
          </Field>
          <Field label="Property name" hint={`What seekers see in search. ${input.title.length}/${MAX_TITLE}`} className="sm:col-span-2">
            <input className={field} maxLength={MAX_TITLE} placeholder="e.g. Sri Sai Men’s PG, Madhapur" value={input.title} onChange={(e) => set({ title: e.target.value })} aria-invalid={!!errors.title || undefined} />
            <Problem>{errors.title}</Problem>
          </Field>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-ink">Available for</span>
            <Segmented label="Available for" options={GENDERS.map((g) => [g, GENDER_LABEL[g]] as const)} value={input.availableFor} onChange={(availableFor) => set({ availableFor })} />
            <Problem>{errors.availableFor}</Problem>
          </div>
        </FormCard>

        <FormCard id="listing-location" title="Location" icon={MapPin}>
          <Field label="City">
            <select className={field} value={input.city} onChange={(e) => set({ city: e.target.value })} aria-invalid={!!errors.city || undefined}>
              <option value="">Choose a city</option>
              {cityOptions.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <Problem>{errors.city}</Problem>
          </Field>
          <Field label="Locality">
            <input className={field} list="listing-localities" autoComplete="off" maxLength={60} placeholder="e.g. Madhapur" value={input.locality} onChange={(e) => set({ locality: e.target.value })} aria-invalid={!!errors.locality || undefined} />
            <datalist id="listing-localities">
              {localities.map((l) => <option key={l} value={l} />)}
            </datalist>
            <Problem>{errors.locality}</Problem>
          </Field>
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
          <CardHead title="Photos" icon={Camera} />
          <div className="p-4">
            <p className="mb-3 text-sm text-muted-2">
              Add {MIN_PHOTOS} to {MAX_PHOTOS} clear, well-lit photos. The first one is the cover; tap the star on another to make it the cover.
            </p>
            <PhotoUploader photos={input.photos} onChange={(photos) => set({ photos })} invalid={!!errors.photos} />
            <Problem>{errors.photos}</Problem>
          </div>
        </section>

        <FormCard id="listing-details" title="More details" icon={ListChecks} right={<span className="text-xs text-muted-2">Optional</span>}>
          <Field label="Security deposit">
            <RupeeField value={input.deposit} onChange={(deposit) => set({ deposit })} placeholder="Amount" />
            <Problem>{errors.deposit}</Problem>
          </Field>
          <Field label="Available from" hint="Leave empty if it is available now.">
            <input className={field} type="date" value={input.availableFrom ?? ""} onChange={(e) => set({ availableFrom: e.target.value || null })} />
          </Field>
          <Field label="Furnishing">
            <select className={field} value={input.furnishing ?? ""} onChange={(e) => set({ furnishing: (e.target.value || null) as PropertyInput["furnishing"] })}>
              <option value="">Not set</option>
              {FURNISHINGS.map((f) => <option key={f} value={f}>{FURNISHING_LABEL[f]}</option>)}
            </select>
          </Field>
          <Field label="Electricity">
            <select className={field} value={input.electricity ?? ""} onChange={(e) => set({ electricity: (e.target.value || null) as PropertyInput["electricity"] })}>
              <option value="">Not set</option>
              {ELECTRICITY_BILLING.map((x) => <option key={x} value={x}>{ELECTRICITY_LABEL[x]}</option>)}
            </select>
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-xs font-bold text-ink">What’s included</legend>
            <div className="flex flex-wrap gap-2">
              <Chip on={input.food} onClick={() => set({ food: !input.food })}>Food</Chip>
              {AMENITIES.map((a) => (
                <Chip key={a} on={input.amenities.includes(a)} onClick={() => set({ amenities: input.amenities.includes(a) ? input.amenities.filter((x) => x !== a) : [...input.amenities, a] })}>
                  {AMENITY_LABEL[a]}
                </Chip>
              ))}
            </div>
          </fieldset>
          <Field label="Description" hint={`Nearby metro or office hubs, house rules, meals: anything a seeker should know. ${input.description.length}/${MAX_DESCRIPTION}`} className="sm:col-span-2">
            <textarea className={`${field} h-28 resize-y py-2`} maxLength={MAX_DESCRIPTION} value={input.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
        </FormCard>

        <section id="listing-contact" className="admin-card scroll-mt-24 rounded-2xl">
          <CardHead title="Contact" icon={PhoneCall} />
          <div className="space-y-4 p-4">
            <p className="text-sm">
              <span className="block font-bold">{formatPhone(contactPhone)}</span>
              <span className="block text-muted-2">
                Your listing contact number: seekers call it{otherWhatsapp ? "" : " and WhatsApp it"} once they log in. Change it for every listing in <ButtonLink href="/manage/settings" size="xs" variant="ghost" className="inline-flex align-baseline">Owner settings</ButtonLink>
              </span>
            </p>
            <label className="flex items-center gap-2.5 text-sm font-semibold">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-brand)]"
                checked={otherWhatsapp}
                onChange={(e) => {
                  setOtherWhatsapp(e.target.checked);
                  if (!e.target.checked) set({ whatsapp: "" });
                }}
              />
              Use a different WhatsApp number for this listing
            </label>
            {otherWhatsapp && (
              <Field label="WhatsApp number" className="max-w-xs">
                <input className={field} type="tel" inputMode="tel" placeholder="10-digit mobile number" value={input.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} aria-invalid={!!errors.whatsapp || undefined} />
                <Problem>{errors.whatsapp}</Problem>
              </Field>
            )}
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <ButtonLink href={LISTINGS} size="sm" variant="ghost">Cancel</ButtonLink>
          {draft && !blocked ? (
            <>
              <Button type="submit" size="sm" variant="neutral" loading={busy === "save"} disabled={busy !== null}>{existing ? "Save draft" : "Save as draft"}</Button>
              <Button size="sm" loading={busy === "publish"} disabled={busy !== null} onClick={() => void save(true)}>Publish property</Button>
            </>
          ) : (
            <Button type="submit" size="sm" loading={busy === "save"} disabled={busy !== null}>{draft ? "Save draft" : "Save changes"}</Button>
          )}
        </div>

        {existing && (
          <section className="admin-card rounded-2xl">
            <CardHead title="Delete" icon={Trash2} />
            <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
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
      </form>

      <aside className="space-y-4 xl:sticky xl:top-24">
        {draft && (
          <section className="admin-card rounded-2xl">
            <CardHead title={stepsDone === steps.length ? "Ready to publish" : "Before you publish"} icon={ListChecks} right={<span className="text-xs text-muted-2 tabular-nums">{stepsDone} of {steps.length}</span>} />
            <div className="p-4">
              <div role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={stepsDone} aria-label="Listing completion" className="h-1.5 overflow-hidden rounded-full bg-ink/[0.08]">
                <div className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 ${stepsDone === steps.length ? "bg-ok" : "bg-brand"}`} style={{ width: `${(stepsDone / steps.length) * 100}%` }} />
              </div>
              <ul className="mt-3 space-y-0.5">
                {steps.map((s) => (
                  <li key={s.label}>
                    <button type="button" onClick={() => goTo(s.card)} className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left text-sm font-semibold hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-brand">
                      <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${s.done ? "border-ok bg-ok text-white" : "border-ink/20 bg-white"}`} aria-hidden>
                        {s.done && <Check className="size-3" strokeWidth={3.5} />}
                      </span>
                      <span className={s.done ? "text-muted-2" : "text-ink"}>{s.label}</span>
                      <span className="sr-only">{s.done ? " (done)" : " (still needed)"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
        <section className="admin-card rounded-2xl">
          <CardHead title="As seekers will see it" icon={Eye} />
          <div className="space-y-3 p-4">
            <ListingPreviewCard input={input} />
            {draft && <LiveWindowNote />}
          </div>
        </section>
      </aside>
    </div>
  );
}
