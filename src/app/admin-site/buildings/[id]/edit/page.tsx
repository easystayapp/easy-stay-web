"use client";

import { ArrowLeft, Building2, History, Layers, Pencil, Plus, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, ErrorCallout, Field, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet, Flash, Notice } from "@/components/admin/ui";
import { Chip } from "@/components/manage/building-form";
import { AMENITY_LABEL, ELECTRICITY_LABEL, END_REASON_LABEL, FURNISHING_LABEL, GENDER_LABEL, KIND_LABEL, RupeeField, TYPE_LABEL, floorLabel, rupees, sizeLabel } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { AdminApiError, adminFetch, dateIN, fieldProblem, istDayStart, ordinal, toDateInput } from "@/lib/client/admin-api";
import { AMENITY_CODES, ELECTRICITY_CODES, END_REASONS, FURNISHING_CODES, GENDER_CODES, KIND_UNIT_TYPES, UNIT_SIZES, type EndReason, type PropertyTypeCode } from "@/lib/manage/models";
import type { OwnerBuildingEdit, OwnerRoomEdit } from "@/types/api";

type D = OwnerBuildingEdit;
type Done = (d: D) => void;
type Tenant = NonNullable<OwnerRoomEdit["beds"][number]["tenant"]>;
const enc = encodeURIComponent;
const LISTING: Record<string, { label: string; tone: "green" | "gray" | "amber" | "blue" }> = {
  ACTIVE: { label: "Online", tone: "green" },
  EXPIRED: { label: "Expired", tone: "amber" },
  PAUSED: { label: "Paused", tone: "gray" },
  RENTED: { label: "Full", tone: "blue" },
};
const floorOptions = Array.from({ length: 41 }, (_, i) => [String(i), floorLabel(i)] as const);
const bedName = (key: string, type: PropertyTypeCode) => (type === "PG_HOSTEL" ? `Bed ${key}` : "Whole unit");
const details = (e: unknown) => (e instanceof AdminApiError ? e.details : null) ?? {};

/* ----------------------------------------------------------------- property */

/** The fields of each form that show their own error; anything else the server refuses is said under the form. */
const DETAIL_FIELDS = ["name", "locality", "pinCode", "gender"];
const TENANT_FIELDS = ["name", "phone", "rent", "joinedAt", "dueDay"];

function Details({ d, onDone }: { d: D; onDone: Done }) {
  const [v, setV] = useState(d.building);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const set = (patch: Partial<D["building"]>) => setV((cur) => ({ ...cur, ...patch }));
  const bad = (k: string) => (problems[k] ? true : undefined);
  /** Each refused field says its own problem under itself. */
  const why = (k: string) => fieldProblem(problems, k, act.error);
  const save = () =>
    act.run(async () => {
      setProblems({});
      try {
        onDone(await adminFetch<D>(`/owner-buildings/${enc(v.id)}`, { method: "PUT", body: v }));
      } catch (e) {
        setProblems(details(e));
        throw e;
      }
    }, "Saved. Every room’s page shows the change.");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Property name" error={why("name")} className="sm:col-span-2">
          <input className={field} maxLength={80} value={v.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={bad("name")} />
        </Field>
        <Field label="Locality" hint={`In ${v.city}. The city and map pin stay as the owner set them.`} error={why("locality")}>
          <input className={field} maxLength={60} value={v.locality} onChange={(e) => set({ locality: e.target.value })} aria-invalid={bad("locality")} />
        </Field>
        <Field label="PIN code" optional error={why("pinCode")}>
          <input className={field} inputMode="numeric" maxLength={6} value={v.pinCode} onChange={(e) => set({ pinCode: e.target.value })} aria-invalid={bad("pinCode")} />
        </Field>
        <Field label="Address" optional className="sm:col-span-2">
          <input className={field} maxLength={200} value={v.houseNumber} onChange={(e) => set({ houseNumber: e.target.value })} />
        </Field>
        <Field label="Landmark" optional className="sm:col-span-2">
          <input className={field} maxLength={120} value={v.landmark} onChange={(e) => set({ landmark: e.target.value })} />
        </Field>
        <Field label="Available for" error={why("gender")}>
          <Select value={v.gender} onChange={(gender) => set({ gender })} options={GENDER_CODES.map((g) => [g, GENDER_LABEL[g]] as const)} aria-invalid={bad("gender")} />
        </Field>
        <Field label="Furnishing">
          <Select value={v.furnishing ?? ""} onChange={(f) => set({ furnishing: f || null })} options={[["", "Not set"], ...FURNISHING_CODES.map((f) => [f, FURNISHING_LABEL[f]] as const)]} />
        </Field>
        <Field label="Electricity" className="sm:col-span-2">
          <Select value={v.electricity ?? ""} onChange={(x) => set({ electricity: x || null })} options={[["", "Not set"], ...ELECTRICITY_CODES.map((x) => [x, ELECTRICITY_LABEL[x]] as const)]} />
        </Field>
        <fieldset className="sm:col-span-2 lg:col-span-4">
          <legend className="mb-1.5 text-xs font-bold text-ink">What’s included</legend>
          <div className="flex flex-wrap gap-2">
            <Chip on={v.food} onClick={() => set({ food: !v.food })}>Food</Chip>
            {AMENITY_CODES.map((a) => (
              <Chip key={a} on={v.amenities.includes(a)} onClick={() => set({ amenities: v.amenities.includes(a) ? v.amenities.filter((x) => x !== a) : [...v.amenities, a] })}>{AMENITY_LABEL[a]}</Chip>
            ))}
          </div>
        </fieldset>
        <Field label="Description" optional className="sm:col-span-2 lg:col-span-4">
          <textarea className={`${field} h-24 resize-y py-2`} maxLength={1500} value={v.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <label className="flex cursor-pointer gap-2.5 text-sm sm:col-span-2 lg:col-span-4">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" checked={v.showWhenFull} onChange={(e) => set({ showWhenFull: e.target.checked })} />
          <span>
            <span className="block font-bold">Keep showing rooms online when full</span>
            <span className="block max-w-[65ch] text-muted-2">A full room stays on easystay.in marked Full. Off: full rooms go offline.</span>
          </span>
        </label>
      </div>
      <p className="mt-3 text-xs text-muted-2">{v.photos} {v.photos === 1 ? "photo" : "photos"}. Photos, the food menu and caretakers are changed by the owner in Manage.</p>
      <Button className="mt-3" type="submit" size="sm" loading={act.busy}>Save details</Button>
      <Note error={DETAIL_FIELDS.some((k) => problems[k]) ? null : act.error} done={act.done} />
    </form>
  );
}

/* -------------------------------------------------------------------- rooms */

/** The room fields that show their own error; anything else the server refuses is said under the form. */
const ROOM_FIELDS = ["first", "count", "number", "type", "size", "rent", "deposit"];

function RoomFields({ kind, type, setType, size, setSize, rent, setRent, deposit, setDeposit, fixedType, why = () => null }: {
  kind: "PG" | "FLATS"; type: PropertyTypeCode; setType: (t: PropertyTypeCode) => void; size: string; setSize: (s: string) => void;
  rent: number | null; setRent: (n: number | null) => void; deposit: number | null; setDeposit: (n: number | null) => void; fixedType?: boolean;
  /** What the server refused, by field: shown under that field. */
  why?: (field: string) => string | null;
}) {
  const types = KIND_UNIT_TYPES[kind];
  return (
    <>
      {types.length > 1 && !fixedType && (
        <Field label="Kind" error={why("type")}>
          <Select value={type} onChange={(t) => { setType(t); setSize(UNIT_SIZES[t][0]); }} options={types.map((t) => [t, TYPE_LABEL[t]] as const)} />
        </Field>
      )}
      <Field label="Size" error={why("size")}>
        <Select value={size} onChange={setSize} options={UNIT_SIZES[type].map((s) => [s, sizeLabel(s)] as const)} />
      </Field>
      <Field label="Monthly rent" hint={type === "PG_HOSTEL" ? "Per bed." : "For the whole unit."} error={why("rent")}>
        <RupeeField value={rent} onChange={setRent} />
      </Field>
      <Field label="Deposit" optional error={why("deposit")}>
        <RupeeField value={deposit} onChange={setDeposit} />
      </Field>
    </>
  );
}

function AddRooms({ d, onDone }: { d: D; onDone: Done }) {
  const kind = d.building.kind;
  const [floor, setFloor] = useState(String(d.floors.at(-1)?.floor ?? 0));
  const [type, setType] = useState<PropertyTypeCode>(KIND_UNIT_TYPES[kind][0]);
  const [size, setSize] = useState<string>(UNIT_SIZES[KIND_UNIT_TYPES[kind][0]][0]);
  const [first, setFirst] = useState("");
  const [count, setCount] = useState("1");
  const [rent, setRent] = useState<number | null>(null);
  const [deposit, setDeposit] = useState<number | null>(null);
  const act = useAction();
  const [problems, setProblems] = useState<Record<string, string>>({});
  const why = (k: string) => fieldProblem(problems, k, act.error);
  const n = Math.max(1, Math.min(50, parseInt(count, 10) || 1));
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void act.run(async () => {
          setProblems({});
          try {
            onDone(await adminFetch<D>(`/owner-buildings/${enc(d.building.id)}/rooms`, { method: "POST", body: { floor: Number(floor), first: first.trim(), count: n, type, size, rent, deposit } }));
            setFirst("");
          } catch (e) {
            setProblems(details(e));
            throw e;
          }
        }, n === 1 ? "Room added." : `${n} rooms added.`);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Floor">
          <Select value={floor} onChange={setFloor} options={floorOptions} />
        </Field>
        <Field label="First number" hint="e.g. 101" error={why("first")}>
          <input className={field} maxLength={12} autoComplete="off" value={first} onChange={(e) => setFirst(e.target.value)} aria-invalid={problems.first ? true : undefined} />
        </Field>
        <Field label="How many" hint="Numbered on from the first, all alike." error={why("count")}>
          <input className={field} type="number" inputMode="numeric" min={1} max={50} value={count} onChange={(e) => setCount(e.target.value)} aria-invalid={problems.count ? true : undefined} />
        </Field>
        <RoomFields kind={kind} type={type} setType={setType} size={size} setSize={setSize} rent={rent} setRent={setRent} deposit={deposit} setDeposit={setDeposit} why={why} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={act.busy}><Plus aria-hidden /> {n === 1 ? "Add room" : `Add ${n} rooms`}</Button>
        <span className="text-xs text-muted-2">New rooms start vacant and offline. Put a bed online from the room once it’s added.</span>
      </div>
      <Note error={ROOM_FIELDS.some((k) => problems[k]) ? null : act.error} done={act.done} />
    </form>
  );
}

/** Adds a tenant to a vacant bed, or edits one who lives there. */
function TenantForm({ room, bed, tenant, onDone, onCancel }: { room: OwnerRoomEdit; bed: string; tenant: Tenant | null; onDone: Done; onCancel: () => void }) {
  const [name, setName] = useState(tenant?.name ?? "");
  const [phone, setPhone] = useState(tenant?.phone ?? "");
  const [rent, setRent] = useState<number | null>(tenant?.rent ?? room.rent);
  const [deposit, setDeposit] = useState<number | null>(tenant?.deposit ?? room.deposit ?? 0);
  const [joined, setJoined] = useState(tenant ? toDateInput(tenant.joinedAt) : "");
  const [dueDay, setDueDay] = useState(tenant?.dueDay ? String(tenant.dueDay) : "");
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const bad = (k: string) => (problems[k] ? true : undefined);
  const why = (k: string) => fieldProblem(problems, k, act.error);
  const save = () =>
    act.run(async () => {
      setProblems({});
      // An emptied due day is sent as null ("the day they joined"), not left out: left out means "keep what it was".
      const body = { bed, name, phone, rent: rent ?? 0, deposit: deposit ?? 0, ...(joined ? { joinedAt: istDayStart(joined) } : {}), dueDay: dueDay === "" ? null : Number(dueDay) };
      try {
        onDone(await adminFetch<D>(tenant ? `/owner-tenants/${enc(tenant.id)}` : `/owner-rooms/${enc(room.id)}/tenants`, { method: tenant ? "PUT" : "POST", body }));
        onCancel();
      } catch (e) {
        setProblems(details(e));
        throw e;
      }
    }, "Saved.");
  return (
    <div className="mt-2 rounded-xl admin-well p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Tenant’s name" error={why("name")}>
          <input className={field} maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={bad("name")} />
        </Field>
        <Field label="Mobile number" error={why("phone")}>
          <input className={field} type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={bad("phone")} />
        </Field>
        <Field label="Monthly rent" error={why("rent")}>
          <RupeeField value={rent} onChange={setRent} invalid={!!problems.rent} />
        </Field>
        <Field label="Deposit" optional>
          <RupeeField value={deposit} onChange={setDeposit} />
        </Field>
        <Field label="Joined on" optional={!tenant} hint={tenant ? undefined : "Empty means today."} error={why("joinedAt")}>
          <input className={field} type="date" value={joined} onChange={(e) => setJoined(e.target.value)} aria-invalid={bad("joinedAt")} />
        </Field>
        <Field label="Rent due day" optional hint="1 to 28. Empty: the day they joined." error={why("dueDay")}>
          <input className={field} type="number" inputMode="numeric" min={1} max={28} value={dueDay} onChange={(e) => setDueDay(e.target.value)} aria-invalid={bad("dueDay")} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="xs" loading={act.busy} onClick={() => void save()}>{tenant ? "Save tenant" : "Add tenant"}</Button>
        <Button size="xs" variant="ghost" disabled={act.busy} onClick={onCancel}>Cancel</Button>
      </div>
      <Note error={TENANT_FIELDS.some((k) => problems[k]) ? null : act.error} />
    </div>
  );
}

/**
 * A tenant's record that has no dates. The lists leave it out and it comes without a name, but it
 * still holds the bed. Saved with the day they joined it is complete, and opens like any other.
 */
function JoinDate({ tenancyId, onDone, onCancel }: { tenancyId: string; onDone: Done; onCancel: () => void }) {
  const [joined, setJoined] = useState("");
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const save = () =>
    act.run(async () => {
      setProblems({});
      try {
        // Only the date is sent: the name, number and rent on the record stay as they are.
        onDone(await adminFetch<D>(`/owner-tenants/${enc(tenancyId)}`, { method: "PUT", body: { joinedAt: istDayStart(joined) } }));
        onCancel();
      } catch (e) {
        setProblems(details(e));
        throw e;
      }
    }, "Saved.");
  return (
    <div className="mt-2 rounded-xl admin-well p-3">
      <p className="mb-3 max-w-[65ch] text-sm text-muted-2">
        This record has no joining date, so its name and rent can’t be shown. Enter the day the tenant joined to complete it. If nobody lives here, record the move-out instead.
      </p>
      <Field label="Joined on" error={fieldProblem(problems, "joinedAt", act.error)} className="max-w-xs">
        <input className={field} type="date" value={joined} onChange={(e) => setJoined(e.target.value)} />
      </Field>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="xs" loading={act.busy} disabled={!joined} onClick={() => void save()}>Save joining date</Button>
        <Button size="xs" variant="ghost" disabled={act.busy} onClick={onCancel}>Cancel</Button>
      </div>
      <Note error={problems.joinedAt ? null : act.error} />
    </div>
  );
}

/** `tenant.name` is said in the confirmation: for a record that comes without one, "this tenant". */
function MoveOut({ tenant, onDone, onCancel }: { tenant: Pick<Tenant, "id" | "name">; onDone: Done; onCancel: () => void }) {
  const [reason, setReason] = useState<EndReason | "">("");
  const [toLet, setToLet] = useState(true);
  const act = useAction();
  return (
    <div className="mt-2 rounded-xl admin-well p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Why they left" optional>
          <Select value={reason} onChange={setReason} options={[["", "Not said"], ...END_REASONS.map((r) => [r, END_REASON_LABEL[r]] as const)]} />
        </Field>
        <label className="flex cursor-pointer items-center gap-2.5 self-end pb-2 text-sm font-semibold">
          <input type="checkbox" className="size-4 accent-primary" checked={toLet} onChange={(e) => setToLet(e.target.checked)} />
          Put the bed online again for 15 days
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ConfirmButton
          size="xs"
          confirmText={`Yes, ${tenant.name} has moved out`}
          disabled={act.busy}
          onConfirm={() =>
            void act.run(async () => {
              onDone(await adminFetch<D>(`/owner-tenants/${enc(tenant.id)}/move-out`, { method: "POST", body: { toLet, reason: reason || null } }));
              onCancel();
            }, "Move-out recorded.")
          }
        >
          Record move-out today
        </ConfirmButton>
        <Button size="xs" variant="ghost" disabled={act.busy} onClick={onCancel}>Cancel</Button>
      </div>
      <Note error={act.error} />
    </div>
  );
}

/** Asks for a reason, then deletes. */
function DeleteWithReason({ label, confirm, path, onDone, after }: { label: string; confirm: string; path: string; onDone?: Done; after?: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const act = useAction();
  if (!open) return <Button size="xs" variant="ghost" onClick={() => setOpen(true)}><Trash2 aria-hidden /> {label}</Button>;
  return (
    <span className="flex w-full flex-wrap items-end gap-2">
      <Field label="Reason" hint="Kept in the audit log." className="min-w-[14rem] flex-1">
        <input className={field} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Field>
      <ConfirmButton
        size="xs"
        confirmText={confirm}
        disabled={act.busy || !reason.trim()}
        onConfirm={() =>
          void act.run(async () => {
            const d = await adminFetch<D>(path, { method: "DELETE", body: { reason } });
            onDone?.(d);
            after?.();
          }, "Deleted.")
        }
      >
        {label}
      </ConfirmButton>
      <Button size="xs" variant="ghost" disabled={act.busy} onClick={() => setOpen(false)}>Cancel</Button>
      {act.error && <span role="alert" className="basis-full text-xs font-semibold text-brand-dark">{act.error}</span>}
    </span>
  );
}

function Room({ d, r, onDone }: { d: D; r: OwnerRoomEdit; onDone: Done }) {
  // What is open in this room: the room's own form, or a bed's tenant / move-out form.
  const [open, setOpen] = useState<null | "room" | `tenant:${string}` | `out:${string}` | `join:${string}`>(null);
  const [number, setNumber] = useState(r.number);
  const [floor, setFloor] = useState(String(r.floor));
  const [size, setSize] = useState(r.size);
  const [rent, setRent] = useState<number | null>(r.rent);
  const [deposit, setDeposit] = useState<number | null>(r.deposit);
  const act = useAction();
  const [problems, setProblems] = useState<Record<string, string>>({});
  // Only while the room's own form is open: the same action state also serves the online buttons.
  const why = (k: string) => (open === "room" ? fieldProblem(problems, k, act.error) : null);
  const can = d.canEdit;
  const online = (action: "offer" | "withdraw" | "repost", bed: string | undefined, ok: string) =>
    act.run(async () => {
      setProblems({});
      onDone(await adminFetch<D>(`/owner-rooms/${enc(r.id)}/online`, { method: "POST", body: { action, bed } }));
    }, ok);
  const listing = r.listing && (LISTING[r.listing.status] ?? { label: r.listing.status, tone: "gray" as const });
  const empty = r.beds.every((b) => !b.tenancyId);
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-bold">{r.name}</span>
          <span className="text-muted-2"> · {sizeLabel(r.size)} · {rupees(r.rent)}{r.deposit != null ? ` · ${rupees(r.deposit)} deposit` : ""}</span>
        </p>
        <span className="flex flex-wrap items-center gap-1.5">
          {r.listing?.blocked ? <Pill tone="red">Listing blocked</Pill> : listing ? <Pill tone={listing.tone}>{listing.label}</Pill> : <Pill tone="gray">Never online</Pill>}
          {r.listing && <Link href={`/listings?id=${enc(r.listing.id)}`} className="text-xs font-bold">Listing</Link>}
          {can && r.listing?.status === "EXPIRED" && <Button size="xs" variant="soft" disabled={act.busy} onClick={() => void online("repost", undefined, "Online for another 15 days.")}>Repost</Button>}
          {can && <Button size="xs" variant="neutral" onClick={() => setOpen(open === "room" ? null : "room")}><Pencil aria-hidden /> Edit room</Button>}
        </span>
      </div>

      {open === "room" && (
        <div className="mt-2 rounded-xl admin-well p-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Number" error={why("number")}>
              <input className={field} maxLength={12} value={number} onChange={(e) => setNumber(e.target.value)} aria-invalid={problems.number ? true : undefined} />
            </Field>
            <Field label="Floor">
              <Select value={floor} onChange={setFloor} options={floorOptions} />
            </Field>
            <RoomFields kind={d.building.kind} type={r.type} setType={() => {}} size={size} setSize={setSize} rent={rent} setRent={setRent} deposit={deposit} setDeposit={setDeposit} fixedType why={why} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              loading={act.busy}
              onClick={() =>
                void act.run(async () => {
                  setProblems({});
                  try {
                    onDone(await adminFetch<D>(`/owner-rooms/${enc(r.id)}`, { method: "PUT", body: { number: number.trim(), floor: Number(floor), size, rent, deposit } }));
                    setOpen(null);
                  } catch (e) {
                    setProblems(details(e));
                    throw e;
                  }
                }, "Saved.")
              }
            >
              Save room
            </Button>
            <Button size="xs" variant="ghost" disabled={act.busy} onClick={() => setOpen(null)}>Cancel</Button>
            {empty && <DeleteWithReason label="Delete room" confirm="Yes, delete this room" path={`/owner-rooms/${enc(r.id)}`} onDone={onDone} />}
          </div>
          {!empty && <p className="mt-2 text-xs text-muted-2">A room with a tenant can’t be deleted or made smaller. Record the move-out first.</p>}
        </div>
      )}

      <ul className="mt-3 space-y-2">
        {r.beds.map((b) => (
          <li key={b.key} className="rounded-xl border border-ink/[0.07] px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="font-semibold">{bedName(b.key, r.type)}: </span>
                {b.tenant ? (
                  <>
                    {b.tenant.name}{" "}
                    <span className="text-muted-2">
                      · {b.tenant.phone} · {rupees(b.tenant.rent)} · since {dateIN(b.tenant.joinedAt)} · rent due {b.tenant.dueDay ? `on the ${ordinal(b.tenant.dueDay)}` : "on the day they joined"}
                    </span>
                    {b.tenant.linked && <span className="ml-1.5"><Pill tone="blue">Uses the app</Pill></span>}
                    {b.tenant.noticeDate && <span className="ml-1.5"><Pill tone="amber">Leaving {dateIN(b.tenant.noticeDate)}</Pill></span>}
                  </>
                ) : b.tenancyId ? (
                  <span className="font-semibold text-warn">Tenant record incomplete</span>
                ) : (
                  <span className="text-muted-2">Vacant{b.toLet ? ", offered online" : ""}</span>
                )}
              </span>
              {can && (
                <span className="flex flex-wrap items-center gap-1.5">
                  {b.tenant ? (
                    <>
                      <Button size="xs" variant="neutral" onClick={() => setOpen(open === `tenant:${b.key}` ? null : `tenant:${b.key}`)}><Pencil aria-hidden /> Edit tenant</Button>
                      <Button size="xs" variant="neutral" onClick={() => setOpen(open === `out:${b.key}` ? null : `out:${b.key}`)}>Move out</Button>
                    </>
                  ) : b.tenancyId ? (
                    // Held by a record with no dates: it can be given its joining date, or ended.
                    <>
                      <Button size="xs" variant="neutral" onClick={() => setOpen(open === `join:${b.key}` ? null : `join:${b.key}`)}><Pencil aria-hidden /> Give joining date</Button>
                      <Button size="xs" variant="neutral" onClick={() => setOpen(open === `out:${b.key}` ? null : `out:${b.key}`)}>Move out</Button>
                    </>
                  ) : (
                    <>
                      <Button size="xs" variant="neutral" onClick={() => setOpen(open === `tenant:${b.key}` ? null : `tenant:${b.key}`)}><UserRound aria-hidden /> Add tenant</Button>
                      {b.toLet ? (
                        <Button size="xs" variant="ghost" disabled={act.busy} onClick={() => void online("withdraw", b.key, "Taken offline.")}>Take offline</Button>
                      ) : (
                        <Button size="xs" variant="soft" disabled={act.busy} onClick={() => void online("offer", b.key, "Online for 15 days.")}>Put online</Button>
                      )}
                    </>
                  )}
                </span>
              )}
            </div>
            {open === `tenant:${b.key}` && !(b.tenancyId && !b.tenant) && <TenantForm room={r} bed={b.key} tenant={b.tenant} onDone={onDone} onCancel={() => setOpen(null)} />}
            {open === `out:${b.key}` && b.tenancyId && <MoveOut tenant={b.tenant ?? { id: b.tenancyId, name: "this tenant" }} onDone={onDone} onCancel={() => setOpen(null)} />}
            {open === `join:${b.key}` && b.tenancyId && !b.tenant && <JoinDate tenancyId={b.tenancyId} onDone={onDone} onCancel={() => setOpen(null)} />}
          </li>
        ))}
      </ul>
      <Note error={open === "room" && ROOM_FIELDS.some((k) => problems[k]) ? null : act.error} done={act.done} />
    </li>
  );
}

/* --------------------------------------------------------------------- page */

export default function EditOwnerBuilding() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  // `fresh`: these forms write back what they were opened with, so they open only on an answer asked
  // for after the page did, never on one kept from before the last save.
  const { data: loaded, error, errorDetails, loading, reload } = useAdminGet<D>(`/owner-buildings/${enc(id)}`, { fresh: true });
  const [changed, setChangedData] = useState<D | null>(null);
  // Said once at the top: the form that made a change is often redrawn or closed by it, taking its own note along.
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const setChanged = (next: D) => {
    setChangedData(next);
    setSavedAt(Date.now());
  };
  const d = changed ?? loaded;
  return (
    <>
      <PageHeader title={d?.building.name ?? "Property"} description="An owner’s own property: its details, rooms, beds and tenants. Every change is kept in the audit log." />
      <Link href={`/buildings/${enc(id)}`} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden /> Back to the property
      </Link>
      {error && (
        <ErrorCallout onRetry={() => void reload()}>
          Couldn’t open this property: {error}{" "}
          {/* The server says why in `details.reason`; its words are for reading and may change. */}
          {errorDetails?.reason === "team_added" && <Link href={`/field/buildings/${enc(id)}`} className="font-bold">Open it under Add properties</Link>}
        </ErrorCallout>
      )}
      {loading && !d ? (
        <ListSkeleton rows={3} />
      ) : (
        d && (
          <>
            {!d.canEdit && <Notice>Only a super admin can change an owner’s property. You can look, but not edit.</Notice>}
            <Flash>{savedAt && `Saved at ${new Date(savedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}. The owner’s app and their tenants see the change now.`}</Flash>
            <p className="mb-4 max-w-[75ch] text-sm text-muted-2">
              {KIND_LABEL[d.building.kind]} of <Link href={`/users?uid=${enc(d.building.ownerId)}`} className="font-bold">{d.building.ownerName || "the owner"}</Link>. Changes are saved as if the owner made them, so they show in the owner’s app and to their tenants at once. Tell the owner before changing rent or tenants.
            </p>
            {d.canEdit && (
              <Panel icon={Building2} title="Property details">
                <Details key={JSON.stringify(d.building)} d={d} onDone={setChanged} />
              </Panel>
            )}
            {d.floors.map((f) => (
              <section key={f.floor} className="admin-card mb-4 overflow-hidden rounded-2xl">
                <CardHead title={floorLabel(f.floor)} icon={Layers} right={<span className="text-xs text-muted-2 tabular-nums">{f.rooms.length} {f.rooms.length === 1 ? "room" : "rooms"}</span>} />
                <ul className="divide-y divide-ink/[0.07]">
                  {f.rooms.map((r) => (
                    <Room key={`${r.id}:${r.number}:${r.floor}:${r.size}:${r.rent}:${r.deposit}`} d={d} r={r} onDone={setChanged} />
                  ))}
                </ul>
              </section>
            ))}
            {d.floors.length === 0 && <p className="admin-card mb-4 rounded-2xl px-5 py-8 text-center text-sm text-muted-2">This property has no rooms yet.</p>}
            {d.canEdit && (
              <Panel icon={Plus} title="Add rooms">
                <AddRooms d={d} onDone={setChanged} />
              </Panel>
            )}
            {d.former.length > 0 && (
              <Panel icon={History} title="Tenants who moved out">
                <ul className="divide-y divide-ink/[0.07]">
                  {d.former.map((t) => (
                    <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span>
                        <span className="font-semibold">{t.name}</span> <span className="text-muted-2">· {t.phone} · {t.room} · left {dateIN(t.leftAt)}</span>
                      </span>
                      {d.canEdit && <DeleteWithReason label="Delete record" confirm="Yes, delete this record" path={`/owner-tenants/${enc(t.id)}`} onDone={setChanged} />}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-2">Deleting a record also removes that tenant’s months from the owner’s collected-rent totals.</p>
              </Panel>
            )}
            {d.canEdit && (
              <Panel icon={Trash2} title="Delete property">
                <p className="mb-3 max-w-[65ch] text-sm text-muted-2">
                  Removes the property with every room and their pages on easystay.in. It is refused while anyone lives there. Records of tenants who moved out are kept, as when the owner deletes a property.
                </p>
                <DeleteWithReason label="Delete property" confirm="Yes, delete permanently" path={`/owner-buildings/${enc(id)}`} after={() => router.push("/buildings")} />
              </Panel>
            )}
          </>
        )
      )}
    </>
  );
}
