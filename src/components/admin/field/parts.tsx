"use client";

import { BadgeCheck, Phone, Printer } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { TICK_NOTE_NEEDED, tickBody } from "@/components/admin/tick-note";
import { ConfirmButton, Field, Note, Pill, announceAdminChange, field, useAction } from "@/components/admin/ui";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import type { ListingFormBackend } from "@/components/manage/listing-form";
import { KIND_LABEL, RowButtons, Table, rupees, td, useWide } from "@/components/manage/ui";
import { CopyLinkButton } from "@/components/manage/website-link";
import { Button, ButtonLink } from "@/components/ui/button";
import { PropertyImage } from "@/components/ui/property-image";
import { WhatsAppLabel } from "@/components/ui/whatsapp-icon";
import { AdminApiError, adminFetch, adminUploadPhoto, count } from "@/lib/client/admin-api";
import { formatPhone } from "@/lib/domain/format";
import type { ListingAction } from "@/lib/domain/listing";
import type { FieldBuildingDetail, FieldBuildingRow, FieldListingDetail, FieldListingRow, FieldOwnerRow } from "@/types/api";

export const FIELD = "/field";
export const ownerHref = (id: string) => `${FIELD}/owners/${encodeURIComponent(id)}`;
export const listingHref = (id: string) => `${FIELD}/properties/${encodeURIComponent(id)}`;
export const boardHref = (id: string) => `${listingHref(id)}/board`;
/** `qr`: the blank QR code to assign to the property once it is saved. */
export const newListingHref = (ownerId?: string, qr?: string | null) => {
  const q = new URLSearchParams({ ...(ownerId ? { owner: ownerId } : {}), ...(qr ? { qr } : {}) }).toString();
  return `${FIELD}/properties/new${q ? `?${q}` : ""}`;
};
export const buildingHref = (id: string) => `${FIELD}/buildings/${encodeURIComponent(id)}`;
export const buildingApi = (id: string) => `/field/buildings/${encodeURIComponent(id)}`;

/**
 * A save the listing form makes for the team. The form calls its backend directly, not through
 * useAction, so the change is announced here: otherwise the console keeps the answers it had from
 * before the save, and the next screen (or this form, opened again) shows the old values.
 */
async function saved<T>(call: Promise<T>): Promise<T> {
  const result = await call;
  announceAdminChange();
  return result;
}

/** Where the form saves a property with rooms: its shared details only; rooms are added on its page. */
export function buildingBackend(owner: FieldOwnerRow, kind: "PG" | "FLATS"): ListingFormBackend {
  return {
    listHref: ownerHref(owner.id),
    drafts: false,
    create: async (input) => ({ id: (await saved(adminFetch<FieldBuildingDetail>("/field/buildings", { method: "POST", body: { ownerId: owner.id, kind, input } }))).building.id }),
    update: (id, input) => saved(adminFetch(buildingApi(id), { method: "PUT", body: { input } })),
    publish: async () => {},
    remove: (id) => saved(adminFetch(buildingApi(id), { method: "DELETE" })),
    publishedHref: (id) => buildingHref(id),
    upload: (file) => adminUploadPhoto(owner.id, file),
    contactNote: (
      <>
        {owner.name}’s number: seekers call it and WhatsApp it once they log in. Change it from{" "}
        <Link href={ownerHref(owner.id)} className="font-bold">the owner’s page</Link>.
      </>
    ),
  };
}

/** Properties with rooms the team registered, as a table (cards on a phone). `owner` adds the owner column. */
export function BuildingsTable({ rows, owner = false }: { rows: FieldBuildingRow[]; owner?: boolean }) {
  // The table needs 44rem; narrower than that (a phone), each property is a card with a full-height button.
  const [box, wide] = useWide(44);
  const online = (b: FieldBuildingRow) =>
    b.handedOver ? <Pill tone="blue">With the owner</Pill> : b.onlineRooms > 0 ? <Pill tone="green">{count(b.onlineRooms, "room")}</Pill> : <Pill tone="gray">Not online</Pill>;
  const open = (b: FieldBuildingRow) => (b.handedOver ? "Open" : b.rooms === 0 ? "Add rooms" : "Manage rooms");
  if (!wide) {
    return (
      <ul ref={box} className="divide-y divide-ink/[0.07]">
        {rows.map((b) => (
          <li key={b.id} className="px-5 py-4">
            <div className="flex items-start gap-3">
              <PropertyImage src={b.coverUrl} alt="" seed={b.id} className="size-12 shrink-0 rounded-xl" iconSize={18} />
              <div className="min-w-0 flex-1 text-sm">
                <span className="inline-flex max-w-full items-center gap-1">
                  <Link href={buildingHref(b.id)} className="truncate font-bold text-ink hover:text-brand-dark">{b.name}</Link>
                  {b.verified && <BadgeCheck className="size-4 shrink-0 fill-ok text-white" aria-label="Verified by EasyStay" />}
                </span>
                <span className="block truncate text-muted-2">{KIND_LABEL[b.kind]} · {b.locality}, {b.city}</span>
                {owner && <Link href={ownerHref(b.fieldOwnerId)} className="block truncate text-muted-2">For {b.ownerName}</Link>}
              </div>
              <span className="shrink-0">{online(b)}</span>
            </div>
            <p className="mt-2 text-sm text-muted-2 tabular-nums">
              {b.rooms === 0 ? <span className="font-semibold text-warn">No rooms yet</span> : <>{count(b.rooms, "room")} · {count(b.beds, "bed")} · {b.freeBeds} free</>}
              {!b.handedOver && b.expiredRooms > 0 && <> · <span className="font-semibold text-warn">{b.expiredRooms} expired</span></>}
            </p>
            <div className="mt-3">
              <ButtonLink href={buildingHref(b.id)} size="sm" variant="neutral">{open(b)}</ButtonLink>
            </div>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div ref={box}>
    <Table head={["Property", ...(owner ? ["Owner"] : []), "Rooms", "Free beds", "Online", ""]} min="40rem">
      {rows.map((b) => (
        <tr key={b.id}>
          <td className={`${td("first")} min-w-[14rem]`}>
            <div className="flex items-center gap-3">
              <PropertyImage src={b.coverUrl} alt="" seed={b.id} className="size-11 shrink-0 rounded-xl" iconSize={18} />
              <div className="min-w-0 max-w-[20rem]">
                <span className="inline-flex max-w-full items-center gap-1">
                  <Link href={buildingHref(b.id)} className="truncate font-bold text-ink hover:text-brand-dark">{b.name}</Link>
                  {b.verified && <BadgeCheck className="size-4 shrink-0 fill-ok text-white" aria-label="Verified by EasyStay" />}
                </span>
                <span className="block text-muted-2">{KIND_LABEL[b.kind]} · {b.locality}, {b.city}</span>
              </div>
            </div>
          </td>
          {owner && (
            <td className={td()}>
              <Link href={ownerHref(b.fieldOwnerId)} className="font-semibold">{b.ownerName}</Link>
            </td>
          )}
          <td className={`${td()} whitespace-nowrap tabular-nums`}>
            {b.rooms === 0 ? <span className="font-semibold text-warn">None yet</span> : b.rooms}
            {b.rooms > 0 && <span className="block text-xs text-muted-2">{count(b.beds, "bed")}</span>}
          </td>
          <td className={`${td()} tabular-nums`}>{b.freeBeds}</td>
          <td className={`${td()} whitespace-nowrap`}>
            {online(b)}
            {!b.handedOver && b.expiredRooms > 0 && <span className="mt-1 block text-xs font-semibold text-warn">{b.expiredRooms} expired</span>}
          </td>
          <td className={td("last")}>
            <RowButtons>
              <ButtonLink href={buildingHref(b.id)} size="xs" variant="neutral">{open(b)}</ButtonLink>
            </RowButtons>
          </td>
        </tr>
      ))}
    </Table>
    </div>
  );
}

/**
 * Where the listing form saves when the team adds a listing for `owner`.
 * `tickNote`: how the place was confirmed, when the new listing is to carry the "Verified by
 * EasyStay" tick; null adds it without the tick. A tick with no note is refused before anything is
 * sent, in the words the server uses. `update` never sends `verified`: an edit leaves the tick as
 * it is (it has its own switch on the listing's page), so it never needs the note.
 */
export function fieldBackend(owner: FieldOwnerRow, tickNote: string | null): ListingFormBackend {
  return {
    listHref: ownerHref(owner.id),
    drafts: false,
    create: async (input) => {
      if (tickNote !== null && !tickNote.trim()) throw new AdminApiError(400, TICK_NOTE_NEEDED, { verifiedNote: "required" }, "invalid_input");
      const body = { ownerId: owner.id, input, ...tickBody(tickNote !== null, tickNote ?? "", "verifiedNote") };
      return (await saved(adminFetch<FieldListingDetail>("/field/properties", { method: "POST", body }))).listing;
    },
    update: (id, input) => saved(adminFetch(`/field/properties/${encodeURIComponent(id)}`, { method: "PUT", body: { input } })),
    publish: async () => {},
    remove: (id) => saved(adminFetch(`/field/properties/${encodeURIComponent(id)}`, { method: "DELETE" })),
    publishedHref: (id) => `${listingHref(id)}?added=1`,
    upload: (file) => adminUploadPhoto(owner.id, file),
    contactNote: (
      <>
        {owner.name}’s number: seekers call it and WhatsApp it once they log in. Change it for all their listings from{" "}
        <Link href={ownerHref(owner.id)} className="font-bold">the owner’s page</Link>.
      </>
    ),
  };
}

export const PhoneLink = ({ phone }: { phone: string }) => (
  <a href={`tel:${phone}`} className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap">
    <Phone className="size-3.5" aria-hidden />
    {formatPhone(phone)}
  </a>
);

export const AccessPill = ({ o }: { o: Pick<FieldOwnerRow, "linkedUid"> }) =>
  o.linkedUid ? <Pill tone="green">Has owner access</Pill> : <Pill tone="gray">No account yet</Pill>;

const blank = { name: "", phone: "", whatsapp: "", email: "", address: "", note: "" };
type OwnerInput = typeof blank;
const inputOf = (o: FieldOwnerRow): OwnerInput => ({ name: o.name, phone: formatPhone(o.phone), whatsapp: o.whatsapp ? formatPhone(o.whatsapp) : "", email: o.email ?? "", address: o.address, note: o.note });

/** Adds an owner the team spoke to, or edits one. `onSaved` gets the saved owner. */
export function OwnerForm({ existing, onSaved, onCancel }: { existing?: FieldOwnerRow; onSaved: (o: FieldOwnerRow) => void; onCancel?: () => void }) {
  const [v, setV] = useState<OwnerInput>(() => (existing ? inputOf(existing) : blank));
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const set = (patch: Partial<OwnerInput>) => setV((cur) => ({ ...cur, ...patch }));
  const bad = (k: keyof OwnerInput) => (problems[k] ? true : undefined);
  const save = () =>
    act.run(async () => {
      setProblems({});
      try {
        const saved = await adminFetch<FieldOwnerRow>(existing ? `/field/owners/${encodeURIComponent(existing.id)}` : "/field/owners", { method: existing ? "PUT" : "POST", body: v });
        onSaved(saved);
        if (!existing) setV(blank);
      } catch (e) {
        if (e instanceof AdminApiError && e.details) setProblems(e.details);
        throw e;
      }
    }, existing ? "Saved." : "Owner added.");
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Owner’s name">
          <input className={field} maxLength={60} autoComplete="off" value={v.name} onChange={(e) => set({ name: e.target.value })} aria-invalid={bad("name")} />
        </Field>
        <Field label="Mobile number" hint="Seekers call this number.">
          <input className={field} type="tel" inputMode="tel" autoComplete="off" placeholder="98765 43210" value={v.phone} onChange={(e) => set({ phone: e.target.value })} aria-invalid={bad("phone")} />
        </Field>
        <Field label={<WhatsAppLabel>WhatsApp number</WhatsAppLabel>} optional hint="Only if it differs from the mobile number.">
          <input className={field} type="tel" inputMode="tel" autoComplete="off" value={v.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} aria-invalid={bad("whatsapp")} />
        </Field>
        <Field label="Email" optional hint="The Google account they would sign in with, if you know it.">
          <input className={field} type="email" autoComplete="off" value={v.email} onChange={(e) => set({ email: e.target.value })} aria-invalid={bad("email")} />
        </Field>
        <Field label="Address" optional className="sm:col-span-2">
          <input className={field} maxLength={300} value={v.address} onChange={(e) => set({ address: e.target.value })} />
        </Field>
        <Field label="Notes" optional hint="For the team only: when you called, what was agreed." className="sm:col-span-2">
          <textarea className={`${field} h-20 resize-y py-2`} maxLength={500} value={v.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" loading={act.busy}>{existing ? "Save changes" : "Add owner"}</Button>
        {onCancel && <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
      <Note error={act.error} done={act.done} />
    </form>
  );
}

const views = (n: number) => `${n} ${n === 1 ? "view" : "views"}`;
const timeLeft = (l: FieldListingRow) => (l.status === "active" && l.daysLeft != null ? (l.daysLeft === 1 ? "1 day left" : `${l.daysLeft} days left`) : null);

/** Pause, resume, repost and mark rented for a listing the team added. */
export function ListingActions({ l, onDone, size = "xs" }: { l: FieldListingRow; onDone: () => void; size?: "sm" | "xs" }) {
  const act = useAction();
  const [doing, setDoing] = useState<ListingAction | null>(null);
  const run = (action: ListingAction, ok: string) => {
    setDoing(action);
    void act
      .run(async () => {
        await adminFetch(`/field/properties/${encodeURIComponent(l.id)}/actions`, { method: "POST", body: { action } });
        onDone();
      }, ok)
      .finally(() => setDoing(null));
  };
  if (l.handedOver) return null;
  const btn = (action: ListingAction, label: string, ok: string, variant: "neutral" | "soft" = "neutral") => (
    <Button key={action} size={size} variant={variant} loading={doing === action} disabled={act.busy} onClick={() => run(action, ok)}>{label}</Button>
  );
  const rented = (
    <ConfirmButton key="rented" size={size} confirmText="Yes, mark rented" disabled={act.busy} onConfirm={() => run("mark_rented", "Marked as rented.")}>Mark rented</ConfirmButton>
  );
  return (
    <>
      {l.status === "active" && [btn("pause", "Pause", "Paused."), rented]}
      {l.status === "paused" && [btn("resume", "Resume", "Live again.", "soft"), rented]}
      {(l.status === "expired" || l.status === "rented") && !l.adminBlockReason && btn("repost", "Repost", "Live again.", "soft")}
      {act.error && <span role="alert" className="basis-full text-right text-xs font-semibold text-brand-dark">{act.error}</span>}
      {act.done && !act.error && <span role="status" className="basis-full text-right text-xs font-semibold text-ok">{act.done}</span>}
    </>
  );
}

/** The listings the team added, as a table (cards on a phone). `owner` adds the owner column. */
export function ListingsTable({ rows, owner = false, onChanged }: { rows: FieldListingRow[]; owner?: boolean; onChanged: () => void }) {
  const title = (l: FieldListingRow) => (
    <span className="inline-flex max-w-full items-center gap-1">
      <Link href={listingHref(l.id)} className="truncate font-bold text-ink hover:text-brand-dark">{l.title}</Link>
      {l.verified && <BadgeCheck className="size-4 shrink-0 fill-ok text-white" aria-label="Verified by EasyStay" />}
    </span>
  );
  const tools = (l: FieldListingRow, size: "sm" | "xs") => (
    <>
      {!l.handedOver && <ButtonLink href={listingHref(l.id)} size={size} variant="neutral">Edit</ButtonLink>}
      {l.status === "active" && !l.adminBlockReason && (
        <ButtonLink href={boardHref(l.id)} size={size} variant="neutral" title="Print a To-Let board with a QR code to this listing"><Printer aria-hidden /> To-Let board</ButtonLink>
      )}
      <CopyLinkButton l={l} size={size} />
      <ListingActions l={l} onDone={onChanged} size={size} />
    </>
  );
  const status = (l: FieldListingRow) => (l.handedOver ? <Pill tone="blue">With the owner</Pill> : <ListingStatusPill status={l.status} blocked={!!l.adminBlockReason} />);
  return (
    <div className="@container">
      <ul className="divide-y divide-ink/[0.07] @[46rem]:hidden">
        {rows.map((l) => (
          <li key={l.id} className="px-5 py-4">
            <div className="flex items-start gap-3">
              <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-12 shrink-0 rounded-xl" iconSize={18} />
              <div className="min-w-0 flex-1 text-sm">
                {title(l)}
                <span className="block truncate text-muted-2">{l.locality}, {l.city}</span>
                {owner && <Link href={ownerHref(l.fieldOwnerId)} className="block truncate text-muted-2">For {l.ownerName}</Link>}
              </div>
              {status(l)}
            </div>
            <p className="mt-2 text-sm text-muted-2">
              <span className="font-semibold text-ink tabular-nums">{rupees(l.rent)}</span>/month · {views(l.viewCount)}
              {timeLeft(l) && <> · <span className={l.daysLeft != null && l.daysLeft <= 3 ? "font-semibold text-warn" : ""}>{timeLeft(l)}</span></>}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">{tools(l, "sm")}</div>
          </li>
        ))}
      </ul>
      <div className="hidden @[46rem]:block">
        <Table head={["Listing", ...(owner ? ["Owner"] : []), "Status", "Rent", "Actions"]} min="46rem">
          {rows.map((l) => (
            <tr key={l.id}>
              <td className={`${td("first")} min-w-[14rem]`}>
                <div className="flex items-center gap-3">
                  <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-11 shrink-0 rounded-xl" iconSize={18} />
                  <div className="min-w-0 max-w-[20rem]">
                    {title(l)}
                    <span className="block text-muted-2">{l.locality}, {l.city} · {views(l.viewCount)}</span>
                    {l.adminBlockReason && <span className="mt-0.5 block font-semibold text-brand-dark">{l.adminBlockReason}</span>}
                  </div>
                </div>
              </td>
              {owner && (
                <td className={td()}>
                  <Link href={ownerHref(l.fieldOwnerId)} className="font-semibold">{l.ownerName}</Link>
                </td>
              )}
              <td className={`${td()} whitespace-nowrap`}>
                {status(l)}
                {!l.handedOver && timeLeft(l) && <span className={`mt-1 block text-xs ${l.daysLeft != null && l.daysLeft <= 3 ? "font-semibold text-warn" : "text-muted-2"}`}>{timeLeft(l)}</span>}
              </td>
              <td className={`${td()} whitespace-nowrap`}>
                <span className="font-semibold tabular-nums">{rupees(l.rent)}</span>
                <span className="block text-xs text-muted-2">a month</span>
              </td>
              <td className={td("last")}><RowButtons>{tools(l, "xs")}</RowButtons></td>
            </tr>
          ))}
        </Table>
      </div>
    </div>
  );
}
