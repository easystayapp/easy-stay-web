"use client";

import { Building2, Camera, Layers, ListChecks, type LucideIcon, MapPin, Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CardHead, Field, Segmented, field } from "@/components/admin/ui";
import { PhotoUploader } from "@/components/owner/photo-uploader";
import { Button, ButtonLink } from "@/components/ui/button";
import { useCatalog } from "@/hooks/use-catalog";
import type { Photo } from "@/lib/domain/types";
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
import { useManage, useManageAction } from "./manage-context";
import { AMENITY_LABEL, ELECTRICITY_LABEL, FURNISHING_LABEL, GENDER_LABEL, KIND_LABEL, floorLabel } from "./ui";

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
export const FormCard = ({ id, title, icon, right, children }: { id?: string; title: string; icon: LucideIcon; right?: React.ReactNode; children: React.ReactNode }) => (
  <section id={id} className="admin-card scroll-mt-24 rounded-2xl">
    <CardHead title={title} icon={icon} right={right} />
    <div className="grid gap-4 p-4 sm:grid-cols-2">{children}</div>
  </section>
);
/** What is wrong with a field, under it. */
export const Problem = ({ children }: { children?: string }) => (children ? <span role="alert" className="mt-1 block text-xs font-semibold text-brand-dark">{children}</span> : null);

/**
 * A PG or building: what all its rooms share. These details become the listing of every
 * room that goes online, so they are filled in once here.
 */
export function BuildingForm({ existing }: { existing: Building | null }) {
  const router = useRouter();
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const { cities } = useCatalog();
  const [kind, setKind] = useState<BuildingKind>(existing?.kind ?? "PG");
  const [d, setD] = useState<BuildingInput>(() => (existing ? buildingInput(existing) : blank));
  // The uploader tracks photos by storage path; photos saved earlier only have their URL.
  const [photos, setPhotos] = useState<Photo[]>(() => (existing?.photoUrls ?? []).map((url) => ({ url, path: url })));
  const [floors, setFloors] = useState(() => existing?.floors ?? []);
  const [checked, setChecked] = useState(false);

  const set = (patch: Partial<BuildingInput>) => setD((x) => ({ ...x, ...patch }));
  const setLoc = (patch: Partial<BuildingInput["location"]>) => setD((x) => ({ ...x, location: { ...x.location, ...patch } }));
  const errors = checked ? buildingInputErrors(d) : {};
  const flats = kind === "FLATS";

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
    if (Object.keys(buildingInputErrors(input)).length > 0) {
      document.getElementById("building-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    let id = existing?.id;
    const ok = await run(async () => {
      id = await repo.saveBuilding(input, kind, existing, { floors });
    }, existing ? "Property saved." : "Property added. Now add its rooms.");
    if (ok && id) router.push(`/manage/properties/${id}`);
  };

  return (
    <form
      id="building-form"
      className="scroll-mt-24 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <FormCard title="Basics" icon={Building2}>
        {!existing && (
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-bold text-ink">What is it?</span>
            <Segmented label="Kind of property" options={[["PG", KIND_LABEL.PG], ["FLATS", KIND_LABEL.FLATS]] as const} value={kind} onChange={setKind} />
            <span className="mt-1 block text-xs text-muted-2">
              {flats ? "A building of flats or private rooms, each let as a whole." : "Rooms with one or more beds, each bed let to one tenant."} This can’t be changed later.
            </span>
          </div>
        )}
        <Field label="Property name" className="sm:col-span-2">
          <input className={field} maxLength={60} placeholder={flats ? "e.g. Lake View Residency" : "e.g. Sunrise PG"} value={d.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={!!errors.name || undefined} />
          <Problem>{errors.name}</Problem>
        </Field>
        <div className="sm:col-span-2">
          <span className="mb-1 block text-xs font-bold text-ink">Who can stay</span>
          <Segmented label="Who can stay" options={GENDER_CODES.map((g) => [g, GENDER_LABEL[g]] as const)} value={d.gender} onChange={(gender) => set({ gender })} />
        </div>
      </FormCard>

      <FormCard title="Address" icon={MapPin}>
        <Field label="City">
          <select
            className={field}
            value={d.location.city}
            onChange={(e) => {
              const c = cities.find((x) => x.name === e.target.value);
              setLoc({ city: e.target.value, state: c?.state ?? "", locality: "" });
            }}
            aria-invalid={!!errors.city || undefined}
          >
            <option value="">Choose a city</option>
            {cityOptions.map((c) => (
              <option key={c.name} value={c.name}>{c.label}</option>
            ))}
          </select>
          <Problem>{errors.city}</Problem>
        </Field>
        <Field label="Locality">
          <input className={field} list="building-localities" autoComplete="off" maxLength={60} placeholder="e.g. Madhapur" value={d.location.locality} onChange={(e) => setLoc({ locality: e.target.value })} aria-invalid={!!errors.locality || undefined} />
          <datalist id="building-localities">
            {(city?.localities ?? []).map((l) => <option key={l} value={l} />)}
          </datalist>
          <Problem>{errors.locality}</Problem>
        </Field>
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

      <section className="admin-card rounded-2xl">
        <CardHead title="Photos" icon={Camera} />
        <div className="p-4">
          <p className="mb-3 text-sm text-muted-2">Rooms can go online once the property has at least 3 photos. Up to 5; the first one is the cover.</p>
          <PhotoUploader photos={photos} onChange={setPhotos} />
        </div>
      </section>

      <FormCard title="Details" icon={ListChecks}>
        <Field label="Furnishing">
          <select className={field} value={d.furnishing ?? ""} onChange={(e) => set({ furnishing: (e.target.value || null) as BuildingInput["furnishing"] })}>
            <option value="">Not set</option>
            {FURNISHING_CODES.map((f) => <option key={f} value={f}>{FURNISHING_LABEL[f]}</option>)}
          </select>
        </Field>
        <Field label="Electricity">
          <select className={field} value={d.electricity ?? ""} onChange={(e) => set({ electricity: (e.target.value || null) as BuildingInput["electricity"] })}>
            <option value="">Not set</option>
            {ELECTRICITY_CODES.map((x) => <option key={x} value={x}>{ELECTRICITY_LABEL[x]}</option>)}
          </select>
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-xs font-bold text-ink">What’s included</legend>
          <div className="flex flex-wrap gap-2">
            <Chip on={d.food} onClick={() => set({ food: !d.food })}>Food</Chip>
            {AMENITY_CODES.map((a) => (
              <Chip key={a} on={d.amenities.includes(a)} onClick={() => set({ amenities: d.amenities.includes(a) ? d.amenities.filter((x) => x !== a) : [...d.amenities, a] })}>
                {AMENITY_LABEL[a]}
              </Chip>
            ))}
          </div>
        </fieldset>
        <Field label="About the property" hint={`Optional. ${d.description.length}/500`} className="sm:col-span-2">
          <textarea className={`${field} h-28 resize-y py-2`} maxLength={500} placeholder="House rules, what’s nearby, who it suits." value={d.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
      </FormCard>

      <section className="admin-card rounded-2xl">
        <CardHead title={flats ? "Floors and flats" : "Floors and rooms"} icon={Layers} />
        <div className="p-4">
          <p className="mb-3 text-sm text-muted-2">Optional. Say how many {flats ? "flats" : "rooms"} each floor has, and the property page shows what’s still to be added.</p>
          {floors.length > 0 && (
            <ul className="mb-3 max-w-md space-y-2">
              {floors.map((f) => (
                <li key={f.floor} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 text-sm font-semibold">{floorLabel(f.floor)}</span>
                  <label className="flex items-center gap-2 text-xs text-muted-2">
                    <input
                      className={`${field} max-w-20 text-center tabular-nums`}
                      inputMode="numeric"
                      aria-label={`${flats ? "Flats" : "Rooms"} on ${floorLabel(f.floor).toLowerCase()}`}
                      value={f.rooms}
                      onChange={(e) => setRooms(f.floor, Number(digitsOf(e.target.value, 2)) || 1)}
                    />
                    {flats ? "flats" : "rooms"}
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="neutral" onClick={addFloor} disabled={(floors.at(-1)?.floor ?? -1) >= MAX_FLOOR}>
              <Plus aria-hidden /> Add {floors.length === 0 ? "ground floor" : "a floor"}
            </Button>
            {floors.length > 0 && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setFloors((f) => f.slice(0, -1))}>
                <Minus aria-hidden /> Remove top floor
              </Button>
            )}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <ButtonLink href={existing ? `/manage/properties/${existing.id}` : "/manage/properties"} size="sm" variant="ghost">Cancel</ButtonLink>
        <Button type="submit" size="sm" loading={busy}>{existing ? "Save changes" : "Add property"}</Button>
      </div>
    </form>
  );
}

/** An option that is on or off, among others like it. */
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`h-9 rounded-full border px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
        on ? "border-brand bg-blush text-brand-dark" : "border-ink/10 bg-white/70 text-ink/80 hover:bg-white"
      }`}
    >
      {children}
    </button>
  );
}
