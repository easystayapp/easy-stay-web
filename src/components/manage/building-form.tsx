"use client";

import { BedDouble, Building as Flats, Building2, Camera, Circle, CircleCheck, ClipboardCheck, Layers, ListChecks, type LucideIcon, MapPin, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, Field, Pill, Segmented, field } from "@/components/admin/ui";
import { PhotoUploader } from "@/components/owner/photo-uploader";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useCatalog } from "@/hooks/use-catalog";
import { useToast } from "@/hooks/use-toast";
import { MIN_PHOTOS } from "@/lib/domain/catalog";
import type { Photo } from "@/lib/domain/types";
import { UPI_ID_PATTERN } from "@/lib/manage/extras";
import {
  AMENITY_CODES,
  type Building,
  type BuildingKind,
  ELECTRICITY_CODES,
  FURNISHING_CODES,
  GENDER_CODES,
  MAX_FLOOR,
  MAX_ROOMS_PER_FLOOR,
  digitsOf,
} from "@/lib/manage/models";
import { type BuildingInput, buildingInputErrors } from "@/lib/manage/repo";
import { cn } from "cn";
import { useManage, useManageAction } from "./manage-context";
import { Dictation } from "@/components/ui/voice-button";
import { SlideThumb } from "@/components/ui/slide-thumb";
import { AMENITY_LABEL, ELECTRICITY_LABEL, FURNISHING_LABEL, GENDER_LABEL, KIND_LABEL, Problem, floorLabel } from "./ui";
import { useUnsavedGuard } from "./use-unsaved-guard";

const blank: BuildingInput = {
  name: "",
  location: { city: "", state: "", locality: "", houseNumber: "", landmark: "", pinCode: "", latitude: null, longitude: null },
  gender: "ANYONE",
  photoUrls: [],
  furnishing: null,
  food: false,
  amenities: [],
  electricity: null,
  description: "",
};

export const buildingInput = (b: Building): BuildingInput => ({
  name: b.name,
  location: b.location,
  gender: b.gender,
  photoUrls: b.photoUrls,
  furnishing: b.furnishing,
  food: b.food,
  amenities: b.amenities,
  electricity: b.electricity,
  description: b.description,
});

/** One part of a long form: a titled card with its fields in two columns. `id` lets a validation error scroll to it. */
export const FormCard = ({ id, title, icon, right, className = "", children }: { id?: string; title: string; icon: LucideIcon; right?: React.ReactNode; className?: string; children: React.ReactNode }) => (
  <section id={id} className={`admin-card scroll-mt-24 rounded-2xl ${className}`}>
    <CardHead title={title} icon={icon} right={right} />
    <div className="grid gap-4 p-4 *:min-w-0 sm:grid-cols-2">{children}</div>
  </section>
);
/** What is wrong with a field, under it. */
const optional = <span className="text-xs text-muted-2">Optional</span>;
const KINDS: readonly (readonly [BuildingKind, LucideIcon, string])[] = [
  ["PG", BedDouble, "Rooms with one or more beds. Each bed is let to one tenant."],
  ["FLATS", Flats, "Flats or private rooms. Each one is let as a whole."],
];
const ADDRESS_FIELDS = ["city", "locality", "houseNumber", "pinCode"] as const;

/**
 * A PG or building: what all its rooms share. These details become the listing of every
 * room that goes online, so they are filled in once here.
 */
export function BuildingForm({ existing }: { existing: Building | null }) {
  const router = useRouter();
  const { repo, isOwner, owns, data } = useManage();
  const { busy, run } = useManageAction();
  const toast = useToast();
  const { cities } = useCatalog();
  const [kind, setKind] = useState<BuildingKind>(existing?.kind ?? "PG");
  const [d, setD] = useState<BuildingInput>(() => (existing ? buildingInput(existing) : blank));
  // The uploader tracks photos by storage path; photos saved earlier only have their URL.
  const [photos, setPhotos] = useState<Photo[]>(() => (existing?.photoUrls ?? []).map((url) => ({ url, path: url })));
  const [floors, setFloors] = useState(() => existing?.floors ?? []);
  // Where rent goes is the owner's alone: a caretaker never sees the field (the rules refuse them).
  const mine = existing ? owns(existing) : isOwner;
  const [upi, setUpi] = useState("");
  /** The UPI ID as saved (buildings/{id}/private/payment); undefined while it loads for an edit. */
  const [savedUpi, setSavedUpi] = useState<string | null | undefined>(existing ? undefined : null);
  const existingId = existing?.id;
  useEffect(() => {
    if (!existingId || !mine) return;
    let stale = false;
    const loaded = (v: string | null) => {
      if (stale) return;
      setSavedUpi(v);
      setUpi(v ?? "");
    };
    void repo.upiId(existingId).then(loaded, () => loaded(null));
    return () => {
      stale = true;
    };
  }, [repo, existingId, mine]);
  const [checked, setChecked] = useState(false);
  // Counts failed saves: each one moves focus to the first field that needs fixing.
  const [attempt, setAttempt] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (attempt === 0) return;
    const bad = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    bad?.focus({ preventScroll: true });
    bad?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [attempt]);

  /** The property was saved but its UPI ID wasn't: why, and the property's id (it may have been added just now). */
  const [upiFailed, setUpiFailed] = useState<{ id: string; why: string } | null>(null);
  // What the form held when it opened, or when it was last saved: anything else is unsaved.
  const snapshot = JSON.stringify({ kind, d, photos: photos.map((p) => p.url), floors });
  const [baseline, setBaseline] = useState(snapshot);
  const [left, setLeft] = useState(false);
  const dirty = !left && (snapshot !== baseline || (mine && savedUpi !== undefined && upi.trim() !== (savedUpi ?? "")));
  const { confirmLeave } = useUnsavedGuard(dirty);

  const set = (patch: Partial<BuildingInput>) => setD((x) => ({ ...x, ...patch }));
  const setLoc = (patch: Partial<BuildingInput["location"]>) => setD((x) => ({ ...x, location: { ...x.location, ...patch } }));
  const needed = buildingInputErrors(d);
  const errors = checked ? needed : {};
  const flats = kind === "FLATS";
  const upiValue = upi.trim();
  const upiBad = mine && upiValue !== "" && !UPI_ID_PATTERN.test(upiValue);

  const city = cities.find((c) => c.name === d.location.city);
  const cityOptions = d.location.city && !city ? [{ name: d.location.city, label: d.location.city }, ...cities] : cities;

  const addFloor = () =>
    setFloors((f) => {
      const top = f.at(-1);
      return top ? (top.floor >= MAX_FLOOR ? f : [...f, { floor: top.floor + 1, rooms: top.rooms }]) : [{ floor: 0, rooms: 4 }];
    });
  const setRooms = (floor: number, rooms: number) => setFloors((f) => f.map((x) => (x.floor === floor ? { ...x, rooms: Math.min(MAX_ROOMS_PER_FLOOR, Math.max(1, rooms)) } : x)));

  const save = async () => {
    setChecked(true);
    const input = { ...d, photoUrls: photos.map((p) => p.url) };
    if (Object.keys(buildingInputErrors(input)).length > 0 || upiBad) {
      setAttempt((n) => n + 1);
      return;
    }
    // A property added a moment ago (its UPI ID failed) is saved as an edit from here on, never added twice.
    const saved = existing ?? (upiFailed ? (data?.buildings.find((b) => b.building.id === upiFailed.id)?.building ?? null) : null);
    let id = saved?.id ?? upiFailed?.id;
    // Why the UPI ID wasn't saved; empty when it was, or when it didn't change.
    let upiProblem = "";
    const ok = await run(async () => {
      // Added a moment ago and not in the live data yet: only the UPI ID is left to save.
      if (saved || !id) id = await repo.saveBuilding(input, kind, saved, { floors });
      // The building is saved by now: a UPI ID that fails must not read as "nothing was saved".
      if (mine && savedUpi !== undefined && upiValue !== (savedUpi ?? "")) {
        await repo.saveUpiId(id, upiValue).catch((e: unknown) => {
          upiProblem = e instanceof Error ? e.message : "Something went wrong.";
        });
      }
    });
    if (!ok || !id) return;
    if (upiProblem) {
      // Stay here with the reason beside the field: a toast would be gone before the next page had loaded.
      setUpiFailed({ id, why: upiProblem });
      setBaseline(JSON.stringify({ kind, d, photos: input.photoUrls, floors }));
      setAttempt((n) => n + 1);
      return;
    }
    setLeft(true);
    toast(existing || upiFailed ? "Property saved." : "Property added. Now add its rooms.");
    router.push(`/manage/properties/${id}`);
  };

  const addressLeft = ADDRESS_FIELDS.filter((k) => needed[k]).length;
  const missing = (needed.name ? 1 : 0) + addressLeft;
  const included = (d.food ? 1 : 0) + d.amenities.length;
  const detailsDone = !!d.furnishing || !!d.electricity || included > 0 || d.description.trim() !== "";
  const roomCount = floors.reduce((n, f) => n + f.rooms, 0);
  const unit = (n: number) => (flats ? (n === 1 ? "flat" : "flats") : n === 1 ? "room" : "rooms");
  const steps: ChecklistStep[] = [
    { id: "building-basics", label: "Basics", done: !needed.name, note: needed.name ? "Name needed" : d.name.trim() },
    { id: "building-address", label: "Address", done: addressLeft === 0, note: addressLeft === 0 ? `${d.location.locality}, ${d.location.city}` : `${addressLeft} ${addressLeft === 1 ? "detail" : "details"} needed` },
    { id: "building-photos", label: "Photos", done: photos.length >= MIN_PHOTOS, note: photos.length >= MIN_PHOTOS ? `${photos.length} added` : `${photos.length} of ${MIN_PHOTOS} needed to go online` },
    { id: "building-details", label: "Details", done: detailsDone, note: detailsDone ? "Added" : "Optional" },
    { id: "building-floors", label: flats ? "Floors and flats" : "Floors and rooms", done: floors.length > 0, note: floors.length > 0 ? `${floors.length} ${floors.length === 1 ? "floor" : "floors"}, ${roomCount} ${unit(roomCount)}` : "Optional" },
  ];
  const cancelHref = upiFailed ? `/manage/properties/${upiFailed.id}` : existing ? `/manage/properties/${existing.id}` : "/manage/properties";
  const cancelLabel = upiFailed ? "Skip the UPI ID" : "Cancel";
  // "Skip the UPI ID" already says what is given up; ask only when something else changed since the save.
  const leaveClick = upiFailed && snapshot === baseline ? undefined : confirmLeave;
  const saveLabel = upiFailed ? "Save UPI ID" : existing ? "Save changes" : "Add property";
  const fixNote =
    checked && (missing > 0 || upiBad)
      ? missing === 0
        ? "Check the UPI ID to save."
        : needed.name && addressLeft > 0
          ? "Fill in the name and the address to save."
          : needed.name
            ? "Give the property a name to save."
            : "Finish the address to save."
      : upiFailed
        ? "The property is saved, but its UPI ID isn’t. Check it and save again, or skip it for now."
        : null;

  return (
    <form
      ref={form}
      id="building-form"
      noValidate
      className="@container scroll-mt-24"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
     <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_19rem]">
      <div className="min-w-0 space-y-4">
      <FormCard id="building-basics" title="Basics" icon={Building2} right={existing ? <Pill>{KIND_LABEL[kind]}</Pill> : undefined}>
        {!existing && (
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-xs font-bold text-ink">What kind of property is it?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {KINDS.map(([value, Icon, text]) => (
                <label
                  key={value}
                  className="flex cursor-pointer items-start gap-4 rounded-xl border border-ink/10 bg-white/70 p-4 hover:bg-white has-[:checked]:border-brand has-[:checked]:bg-blush/70 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand"
                >
                  <input type="radio" name="building-kind" className="peer sr-only" checked={kind === value} onChange={() => setKind(value)} />
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-ink/[0.05] text-muted-2 peer-checked:bg-white peer-checked:text-brand" aria-hidden><Icon className="size-[18px]" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">{KIND_LABEL[value]}</span>
                    <span className="block text-xs text-muted-2">{text}</span>
                  </span>
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-ink/25 bg-white peer-checked:border-brand peer-checked:bg-brand" aria-hidden>
                    <span className="size-1.5 rounded-full bg-white" />
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-2">This can’t be changed after the property is added.</p>
          </fieldset>
        )}
        <Field label="Property name">
          <input className={field} maxLength={60} placeholder={flats ? "e.g. Lake View Residency" : "e.g. Sunrise PG"} value={d.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={!!errors.name || undefined} />
          <Problem>{errors.name}</Problem>
        </Field>
        <div>
          <span className="mb-1 block text-xs font-bold text-ink">Who can stay</span>
          <Segmented label="Who can stay" options={GENDER_CODES.map((g) => [g, GENDER_LABEL[g]] as const)} value={d.gender} onChange={(gender) => set({ gender })} />
        </div>
      </FormCard>

      <FormCard id="building-address" title="Address" icon={MapPin} className="relative z-10">
        <Field label="City">
          <Select
            placeholder="Choose a city"
            value={d.location.city}
            onChange={(name) => {
              const c = cities.find((x) => x.name === name);
              setLoc({ city: name, state: c?.state ?? "", locality: "" });
            }}
            options={cityOptions.map((c) => [c.name, c.label] as const)}
            aria-invalid={!!errors.city || undefined}
          />
          <Problem>{errors.city}</Problem>
        </Field>
        <div>
          <label htmlFor="building-locality" className="mb-1 block text-xs font-bold text-ink">Locality</label>
          <SuggestInput
            id="building-locality"
            maxLength={60}
            disabled={!d.location.city}
            placeholder={d.location.city ? `e.g. ${city?.localities[0] ?? "Madhapur"}` : "Choose the city first"}
            value={d.location.locality}
            onChange={(locality) => setLoc({ locality })}
            options={city?.localities ?? []}
            invalid={!!errors.locality && !!d.location.city}
          />
          <Problem>{d.location.city ? errors.locality : undefined}</Problem>
        </div>
        <Field label="Building or house number">
          <input className={field} maxLength={60} placeholder="e.g. Plot 42, Road 3" value={d.location.houseNumber} onChange={(e) => setLoc({ houseNumber: e.target.value })} aria-invalid={!!errors.houseNumber || undefined} />
          <Problem>{errors.houseNumber}</Problem>
        </Field>
        <Field label="PIN code">
          <input className={field} inputMode="numeric" placeholder="6 digits" value={d.location.pinCode} onChange={(e) => setLoc({ pinCode: digitsOf(e.target.value, 6) })} aria-invalid={!!errors.pinCode || undefined} />
          <Problem>{errors.pinCode}</Problem>
        </Field>
        <Field label="Landmark" hint="Optional. Helps people find the building." className="sm:col-span-2">
          <input className={field} maxLength={100} placeholder="e.g. Behind Cyber Towers" value={d.location.landmark} onChange={(e) => setLoc({ landmark: e.target.value })} />
        </Field>
      </FormCard>

      <section id="building-photos" className="admin-card scroll-mt-24 rounded-2xl">
        <CardHead
          title="Photos"
          icon={Camera}
          right={photos.length >= MIN_PHOTOS ? <Pill tone="green">Enough to go online</Pill> : <Pill tone="amber">{photos.length} of {MIN_PHOTOS} to go online</Pill>}
        />
        <div className="p-4">
          <p className="mb-4 text-sm text-muted-2">Rooms can go online once the property has at least {MIN_PHOTOS} photos. You can save without them and add them later. The first one is the cover.</p>
          <PhotoUploader photos={photos} onChange={setPhotos} />
        </div>
      </section>

      <FormCard id="building-details" title="Details" icon={ListChecks} right={optional}>
        <Field label="Furnishing">
          <Select value={d.furnishing ?? ""} onChange={(v) => set({ furnishing: v || null })} options={[["", "Not set"], ...FURNISHING_CODES.map((f) => [f, FURNISHING_LABEL[f]] as const)]} />
        </Field>
        <Field label="Electricity">
          <Select value={d.electricity ?? ""} onChange={(v) => set({ electricity: v || null })} options={[["", "Not set"], ...ELECTRICITY_CODES.map((x) => [x, ELECTRICITY_LABEL[x]] as const)]} />
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-xs font-bold text-ink">What’s included</legend>
          <div className="flex flex-wrap gap-2">
            <Chip on={d.food} onClick={() => set({ food: !d.food })}>Food</Chip>
            {AMENITY_CODES.map((a) => (
              <Chip key={a} on={d.amenities.includes(a)} onClick={() => set({ amenities: d.amenities.includes(a) ? d.amenities.filter((x) => x !== a) : [...d.amenities, a] })}>
                {AMENITY_LABEL[a]}
              </Chip>
            ))}
          </div>
        </fieldset>
        <Field label="About the property" hint={`${d.description.length} of 500 characters`} className="sm:col-span-2">
          <Dictation value={d.description} onChange={(description) => set({ description })} maxLength={500}>
            <textarea className={`${field} h-28 resize-y py-2`} maxLength={500} placeholder="House rules, what’s nearby, who it suits." value={d.description} onChange={(e) => set({ description: e.target.value })} />
          </Dictation>
        </Field>
        {mine && (
          <Field label="UPI ID for rent" hint="Optional. Linked tenants then see a Pay rent button. The money goes straight to you; EasyStay never holds it." className="sm:col-span-2">
            <input
              className={`${field} disabled:opacity-60`}
              maxLength={100}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={savedUpi === undefined}
              placeholder={savedUpi === undefined ? "Loading…" : "e.g. sunrisepg@okaxis"}
              value={upi}
              onChange={(e) => setUpi(e.target.value.trim())}
              aria-invalid={(checked && upiBad) || !!upiFailed || undefined}
            />
            <Problem>{checked && upiBad ? "A UPI ID looks like name@bank." : upiFailed ? `The property is saved, but this UPI ID isn’t. ${upiFailed.why}` : undefined}</Problem>
          </Field>
        )}
      </FormCard>

      <section id="building-floors" className="admin-card scroll-mt-24 rounded-2xl">
        <CardHead title={flats ? "Floors and flats" : "Floors and rooms"} icon={Layers} right={optional} />
        <div className="p-4">
          <p className="mb-4 text-sm text-muted-2">Say how many {flats ? "flats" : "rooms"} each floor has, and the property page shows what’s still to be added.</p>
          {floors.length > 0 && (
            <ul className="mb-4 max-w-sm divide-y divide-ink/[0.07] rounded-xl border border-ink/[0.08] bg-white/60">
              {floors.map((f) => {
                const name = floorLabel(f.floor);
                return (
                  <li key={f.floor} className="flex items-center gap-2 py-2 pr-2 pl-3">
                    <span className="min-w-0 flex-1 text-sm font-semibold">{name}</span>
                    <Button type="button" size="icon-sm" variant="neutral" aria-label={`One fewer on ${name.toLowerCase()}`} disabled={f.rooms <= 1} onClick={() => setRooms(f.floor, f.rooms - 1)}><Minus aria-hidden /></Button>
                    <CountBox label={`${flats ? "Flats" : "Rooms"} on ${name.toLowerCase()}`} value={f.rooms} onChange={(rooms) => setRooms(f.floor, rooms)} />
                    <Button type="button" size="icon-sm" variant="neutral" aria-label={`One more on ${name.toLowerCase()}`} disabled={f.rooms >= MAX_ROOMS_PER_FLOOR} onClick={() => setRooms(f.floor, f.rooms + 1)}><Plus aria-hidden /></Button>
                    <span className="w-10 text-xs text-muted-2">{unit(f.rooms)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="neutral" onClick={addFloor} disabled={(floors.at(-1)?.floor ?? -1) >= MAX_FLOOR}>
              <Plus aria-hidden /> Add {floors.length === 0 ? "ground floor" : "a floor"}
            </Button>
            {floors.length > 0 && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setFloors((f) => f.slice(0, -1))}>
                <Minus aria-hidden /> Remove top floor
              </Button>
            )}
            {floors.length > 0 && <span className="text-xs text-muted-2">{roomCount} {unit(roomCount)} in all</span>}
          </div>
        </div>
      </section>
      </div>

      {/* Beside the form on a wide screen: what is still needed, and the save button always in reach. */}
      <aside aria-label="Checklist" className="admin-card sticky top-24 hidden rounded-2xl @4xl:block">
        <CardHead title={existing ? "Checklist" : "Before you add it"} icon={ClipboardCheck} />
        <ChecklistSteps steps={steps} />
        <div className="space-y-2 border-t border-ink/[0.07] p-4">
          {fixNote && <p role="alert" className="text-xs font-semibold text-brand-dark">{fixNote}</p>}
          <Button type="submit" size="sm" block loading={busy}>{saveLabel}</Button>
          <ButtonLink href={cancelHref} size="sm" variant="ghost" block onClick={leaveClick}>{cancelLabel}</ButtonLink>
          {!existing && <p className="text-xs text-muted-2">Only the name and address are needed now. The rest can be added later.</p>}
        </div>
      </aside>
     </div>

      {/* On a narrower screen the same actions ride along the bottom. */}
      <div className="sticky bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-20 mt-4 @4xl:hidden">
        <div className="admin-float flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl p-2">
          {/* On a phone there is room for the buttons only, so the line shows just when something is wrong. */}
          <p className={`min-w-0 px-2 text-xs font-semibold ${fixNote ? "w-full pt-1 text-brand-dark sm:w-auto sm:flex-1 sm:pt-0" : "hidden flex-1 text-muted-2 sm:block"}`} role={fixNote ? "alert" : undefined}>
            {fixNote ?? (missing === 0 ? "Ready to save." : "Name and address are needed. The rest can wait.")}
          </p>
          <span className="ml-auto flex items-center gap-2">
            <ButtonLink href={cancelHref} size="sm" variant="ghost" onClick={leaveClick}>{cancelLabel}</ButtonLink>
            <Button type="submit" size="sm" loading={busy}>{saveLabel}</Button>
          </span>
        </div>
      </div>
    </form>
  );
}

/**
 * A floor's count, typed. The box may be empty while a new number is typed (so clearing "4" and
 * typing 6 gives 6, not 16); it shows the count that is kept, within its limits, once it is left.
 */
function CountBox({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  /** What is being typed; null while the box just shows the count. */
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      className={cn(field, "h-8 w-12 px-1 text-center tabular-nums")}
      inputMode="numeric"
      aria-label={label}
      value={text ?? value}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const digits = digitsOf(e.target.value, 2);
        setText(digits);
        if (digits !== "") onChange(Number(digits));
      }}
      onBlur={() => setText(null)}
    />
  );
}

export interface ChecklistStep {
  /** The id of the form section this step is filled in. */
  id: string;
  label: string;
  done: boolean;
  note: string;
}
/** What a long form still needs, one row a section; a row jumps to its section. */
export const ChecklistSteps = ({ steps }: { steps: ChecklistStep[] }) => (
  <ol className="p-2">
    {steps.map((step) => (
      <li key={step.label}>
        <a href={`#${step.id}`} className="flex items-start gap-2 rounded-xl px-3 py-2 text-ink no-underline hover:bg-white/80 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
          {step.done ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0 text-ink/25" aria-hidden />}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">{step.label}<span className="sr-only">{step.done ? ", done" : ", not done"}</span></span>
            <span className="block truncate text-xs text-muted-2">{step.note}</span>
          </span>
        </a>
      </li>
    ))}
  </ol>
);

/** A text box that offers known values as you type and still takes any other. */
export function SuggestInput({ id, value, onChange, options, placeholder, disabled, maxLength, invalid }: { id: string; value: string; onChange: (v: string) => void; options: readonly string[]; placeholder?: string; disabled?: boolean; maxLength?: number; invalid?: boolean }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = `${id}-options`;
  const q = value.trim().toLowerCase();
  // What starts with the typed letters comes first, then what merely contains them.
  const shown = q ? [...options.filter((o) => o.toLowerCase().startsWith(q)), ...options.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q))] : options;
  // Nothing to offer once what's typed is the one match.
  const show = open && shown.length > 0 && !(shown.length === 1 && shown[0].toLowerCase() === q);
  const current = show && active >= 0 && active < shown.length ? active : -1;
  const pick = (o: string) => {
    onChange(o);
    setOpen(false);
    setActive(-1);
  };
  useEffect(() => {
    if (current >= 0) document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, listId]);

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
        aria-invalid={invalid || undefined}
        className={`${field} disabled:cursor-not-allowed disabled:opacity-60`}
        autoComplete="off"
        disabled={disabled}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!show) return setOpen(true);
            setActive(e.key === "ArrowDown" ? (current + 1) % shown.length : current <= 0 ? shown.length - 1 : current - 1);
          } else if (e.key === "Enter" && current >= 0) {
            e.preventDefault();
            pick(shown[current]);
          } else if (e.key === "Escape" && show) {
            setOpen(false);
          }
        }}
      />
      {show && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-20 mt-2 max-h-56 origin-top animate-in overflow-y-auto rounded-[20px] glass-menu p-2 duration-200 ease-emphasized fade-in-0 slide-in-from-top-1 motion-reduce:slide-in-from-top-0">
          <SlideThumb as="li" menu className="thumb-tint rounded-xl" />
          {shown.map((o, i) => (
            <li
              key={o}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              // Keeps focus in the text box, so the click isn't lost to a blur.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(o)}
              className={`relative z-[1] flex min-h-9 cursor-pointer items-center rounded-xl px-3 py-2 text-sm font-medium ${i === current ? "text-brand-dark" : "text-ink"}`}
            >
              {o}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One of several things that can each be included: a checkbox and its label, boxed so the group reads as a row of options. */
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <label
      className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border pr-4 pl-3 text-sm font-semibold ${
        on ? "border-brand/50 bg-blush text-brand-dark" : "border-ink/10 bg-white/70 text-ink/80 hover:bg-white"
      }`}
    >
      <Checkbox checked={on} onCheckedChange={onClick} className="size-[18px] rounded-[5px]" />
      {children}
    </label>
  );
}
