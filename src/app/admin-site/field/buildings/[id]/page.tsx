"use client";

import { ArrowLeft, BadgeCheck, BedDouble, Building2, ExternalLink, Layers, Pencil, Plus, Printer, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { FIELD, PhoneLink, buildingApi, buildingHref, ownerHref } from "@/components/admin/field/parts";
import { Select } from "@/components/admin/select";
import { TICK_NOTE_NEEDED, tickBody } from "@/components/admin/tick-note";
import { TickNoteField, TickSwitch } from "@/components/admin/tick-note-field";
import { CardHead, ConfirmButton, ErrorCallout, Field, Flash, ListSkeleton, Note, PageHeader, Panel, Pill, field, useAction, useAdminGet } from "@/components/admin/ui";
import { ListingStatusPill } from "@/components/manage/listing-ui";
import { KIND_LABEL, RowButtons, RupeeField, Table, floorLabel, rupees, td, useWide } from "@/components/manage/ui";
import { WebsiteLinkCard, listingUrl } from "@/components/manage/website-link";
import { Button, ButtonLink } from "@/components/ui/button";
import { AdminApiError, adminFetch, fieldProblem } from "@/lib/client/admin-api";
import { PROPERTY_TYPE_LABEL, SHARING_BY_TYPE, SHARING_FIELD_LABEL, SHARING_LABEL } from "@/lib/domain/catalog";
import type { PropertyType, SharingOption } from "@/lib/domain/types";
import type { FieldBuildingDetail, FieldRoom } from "@/types/api";

/** Beds in a room of this size: a PG room has one per sharer; a private room or a flat is let whole. */
const bedsIn = (type: PropertyType, sharing: SharingOption) => (type === "pg" ? Math.max(1, parseInt(sharing, 10) || 1) : 1);
const bedOptions = (n: number, whole: boolean) =>
  Array.from({ length: n + 1 }, (_, i) => [String(i), whole ? (i === 0 ? "Not available" : "Available") : i === 0 ? "None free" : i === n ? `All ${n} free` : `${i} free`] as const);
const MAX_FLOOR = 40;
const floorOptions = Array.from({ length: MAX_FLOOR + 1 }, (_, i) => [String(i), floorLabel(i)] as const);
const typesOf = (kind: "PG" | "FLATS"): PropertyType[] => (kind === "PG" ? ["pg"] : ["flat", "room"]);

type Reload = (d: FieldBuildingDetail) => void;

/** Adds rooms to a floor: one, or a run of them numbered on from the first. */
function AddRooms({ d, onDone }: { d: FieldBuildingDetail; onDone: Reload }) {
  const types = typesOf(d.building.kind);
  const lastFloor = d.floors.at(-1)?.floor;
  const [floor, setFloor] = useState(String(lastFloor ?? 0));
  const [type, setType] = useState<PropertyType>(types[0]);
  const [sharing, setSharing] = useState<SharingOption>(SHARING_BY_TYPE[types[0]][0]);
  const [first, setFirst] = useState("");
  const [count, setCount] = useState("1");
  const [rent, setRent] = useState<number | null>(null);
  const [deposit, setDeposit] = useState<number | null>(null);
  const beds = bedsIn(type, sharing);
  const [free, setFree] = useState<string | null>(null);
  // Off until someone says so: the tick tells seekers the team checked the place.
  const [verified, setVerified] = useState(false);
  // How the place was confirmed: asked for only when the box is ticked, and sent with it.
  const [verifiedNote, setVerifiedNote] = useState("");
  const [problems, setProblems] = useState<Record<string, string>>({});
  const act = useAction();
  const freeNow = Math.min(beds, free === null ? beds : Number(free));
  const n = Math.max(1, Math.min(50, parseInt(count, 10) || 1));
  // The tick is offered with the first rooms only; later rooms follow the property, whatever is sent.
  const firstRooms = d.building.rooms === 0;
  const add = () => {
    // The server refuses the tick without the note: said here first, under the note's own box.
    if (firstRooms && verified && !verifiedNote.trim()) {
      setProblems({ verifiedNote: TICK_NOTE_NEEDED });
      return;
    }
    return act.run(async () => {
      setProblems({});
      try {
        const next = await adminFetch<FieldBuildingDetail>(`${buildingApi(d.building.id)}/rooms`, {
          method: "POST",
          body: { floor: Number(floor), first: first.trim(), count: n, type, sharing, rent, deposit, freeBeds: freeNow, ...(firstRooms ? tickBody(verified, verifiedNote, "verifiedNote") : {}) },
        });
        onDone(next);
        setFirst("");
        setVerified(false);
        setVerifiedNote("");
      } catch (e) {
        const details = (e as { details?: Record<string, string> }).details;
        if (details) setProblems(details);
        throw e;
      }
    }, n === 1 ? "Room added." : `${n} rooms added.`);
  };
  const whole = type !== "pg";
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Floor">
          <Select value={floor} onChange={setFloor} options={floorOptions} aria-invalid={problems.floor ? true : undefined} />
        </Field>
        {types.length > 1 && (
          <Field label="Kind">
            <Select
              value={type}
              onChange={(t) => {
                setType(t);
                setSharing(SHARING_BY_TYPE[t][0]);
                setFree(null);
              }}
              options={types.map((t) => [t, PROPERTY_TYPE_LABEL[t]] as const)}
            />
          </Field>
        )}
        <Field label={SHARING_FIELD_LABEL[type]}>
          <Select
            value={sharing}
            onChange={(s) => {
              setSharing(s);
              setFree(null);
            }}
            options={SHARING_BY_TYPE[type].map((s) => [s, SHARING_LABEL[s]] as const)}
          />
        </Field>
        <Field label={whole ? "First number" : "First room number"} hint="e.g. 101">
          <input className={field} maxLength={12} autoComplete="off" value={first} onChange={(e) => setFirst(e.target.value)} aria-invalid={problems.first ? true : undefined} />
        </Field>
        <Field label="How many" hint={n > 1 && first.trim() ? `Numbered on from ${first.trim()}, all the same.` : "Rooms alike on this floor."}>
          <input className={field} type="number" inputMode="numeric" min={1} max={50} value={count} onChange={(e) => setCount(e.target.value)} aria-invalid={problems.count ? true : undefined} />
        </Field>
        <Field label="Monthly rent" hint={whole ? "For the whole unit." : "Per bed."}>
          <RupeeField value={rent} onChange={setRent} placeholder="8,000" invalid={!!problems.rent} />
        </Field>
        <Field label="Security deposit" optional>
          <RupeeField value={deposit} onChange={setDeposit} placeholder="Amount" invalid={!!problems.deposit} />
        </Field>
        <Field label={whole ? "Available now?" : "Beds free now"} hint={whole ? undefined : `Of ${beds} in each room.`}>
          <Select value={String(freeNow)} onChange={setFree} options={bedOptions(beds, whole)} />
        </Field>
      </div>
      {firstRooms && (
        <label className="mt-3 flex cursor-pointer gap-2.5 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={verified}
            onChange={(e) => {
              setVerified(e.target.checked);
              setProblems({});
            }}
          />
          <span>
            <span className="flex items-center gap-1 font-bold">Verified by EasyStay <BadgeCheck className="size-4 fill-ok text-white" aria-hidden /></span>
            <span className="block max-w-[65ch] text-muted-2">Tick it when you visited the place or confirmed it with the owner. Seekers see a green tick beside its name. Left off, the rooms go online without it.</span>
          </span>
        </label>
      )}
      {firstRooms && verified && (
        <TickNoteField className="mt-3 max-w-xl" value={verifiedNote} onChange={setVerifiedNote} error={fieldProblem(problems, "verifiedNote", act.error)} />
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={act.busy}><Plus aria-hidden /> {n === 1 ? "Add room" : `Add ${n} rooms`}</Button>
        <span className="text-xs text-muted-2">{freeNow > 0 ? "Rooms with a free bed go online at once, for 15 days." : "With nothing free, the rooms are saved but stay offline."}</span>
      </div>
      <Note error={problems.verifiedNote ? null : act.error} done={problems.verifiedNote ? null : act.done} />
    </form>
  );
}

/**
 * One room of a floor: shows it, or edits its number, size, rent, deposit and free beds.
 * A table row where there is room for the table; `card`: a list item, with buttons a thumb can hit.
 */
function RoomRow({ r, locked, onDone, card = false }: { r: FieldRoom; locked: boolean; onDone: Reload; card?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [number, setNumber] = useState(r.number);
  const [sharing, setSharing] = useState(r.sharing);
  const [rent, setRent] = useState<number | null>(r.rent);
  const [deposit, setDeposit] = useState<number | null>(r.deposit);
  const [free, setFree] = useState(String(r.freeBeds));
  const act = useAction();
  const whole = r.type !== "pg";
  const beds = bedsIn(r.type, sharing);
  const api = `/field/rooms/${encodeURIComponent(r.id)}`;
  const open = () => {
    setNumber(r.number);
    setSharing(r.sharing);
    setRent(r.rent);
    setDeposit(r.deposit);
    setFree(String(r.freeBeds));
    setEditing(true);
  };
  const [problems, setProblems] = useState<Record<string, string>>({});
  const why = (k: string) => fieldProblem(problems, k, act.error);
  const size = card ? "sm" : "xs";
  const save = () =>
    act.run(async () => {
      setProblems({});
      try {
        onDone(await adminFetch<FieldBuildingDetail>(api, { method: "PUT", body: { number: number.trim(), sharing, rent, deposit, freeBeds: Math.min(beds, Number(free)) } }));
        setEditing(false);
      } catch (e) {
        if (e instanceof AdminApiError && e.details) setProblems(e.details);
        throw e;
      }
    }, "Saved.");
  const remove = () => act.run(async () => onDone(await adminFetch<FieldBuildingDetail>(api, { method: "DELETE" })), "Removed.");

  const freeText = whole ? (r.freeBeds > 0 ? "Available" : <span className="text-muted-2">Not available</span>) : <>{r.freeBeds} <span className="text-muted-2">of {r.beds} free</span></>;
  const online = r.listing ? <ListingStatusPill status={r.listing.status} blocked={!!r.listing.adminBlockReason} /> : <Pill tone="gray">Offline</Pill>;
  const left = r.listing?.status === "active" && r.listing.daysLeft != null ? (
    <span className={`mt-1 block text-xs ${r.listing.daysLeft <= 3 ? "font-semibold text-warn" : "text-muted-2"}`}>{r.listing.daysLeft === 1 ? "1 day left" : `${r.listing.daysLeft} days left`}</span>
  ) : null;
  const tools = !locked && (
    <>
      <Button size={size} variant="neutral" disabled={act.busy} onClick={open}><Pencil aria-hidden /> Edit</Button>
      <ConfirmButton size={size} confirmText="Yes, delete room" disabled={act.busy} onConfirm={() => void remove()}>Delete</ConfirmButton>
      {act.error && <span role="alert" className={`basis-full text-xs font-semibold text-brand-dark ${card ? "" : "text-right"}`}>{act.error}</span>}
    </>
  );

  if (editing) {
    const form = (
      <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Number" error={why("number")}>
              <input className={field} maxLength={12} value={number} onChange={(e) => setNumber(e.target.value)} aria-invalid={problems.number ? true : undefined} />
            </Field>
            <Field label={SHARING_FIELD_LABEL[r.type]}>
              <Select value={sharing} onChange={setSharing} options={SHARING_BY_TYPE[r.type].map((s) => [s, SHARING_LABEL[s]] as const)} />
            </Field>
            <Field label="Monthly rent" error={why("rent")}>
              <RupeeField value={rent} onChange={setRent} />
            </Field>
            <Field label="Deposit" optional error={why("deposit")}>
              <RupeeField value={deposit} onChange={setDeposit} />
            </Field>
            <Field label={whole ? "Available now?" : "Beds free now"}>
              <Select value={String(Math.min(beds, Number(free)))} onChange={setFree} options={bedOptions(beds, whole)} />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size={size} loading={act.busy} onClick={() => void save()}>Save room</Button>
            <Button size={size} variant="ghost" disabled={act.busy} onClick={() => setEditing(false)}>Cancel</Button>
          </div>
          <Note error={["number", "rent", "deposit"].some((k) => problems[k]) ? null : act.error} />
      </>
    );
    return card ? (
      <li className="px-5 py-4">{form}</li>
    ) : (
      <tr>
        <td colSpan={6} className="px-5 py-4">{form}</td>
      </tr>
    );
  }
  if (card) {
    return (
      <li className="px-5 py-4 text-sm">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="block font-bold">{r.name}</span>
            <span className="block text-muted-2">{SHARING_LABEL[r.sharing]}</span>
          </div>
          <span className="shrink-0 text-right">{online}{left}</span>
        </div>
        <p className="mt-2 tabular-nums">
          <span className="font-semibold">{rupees(r.rent)}</span><span className="text-muted-2">/month{r.deposit != null && ` · ${rupees(r.deposit)} deposit`}</span>
          <span className="text-muted-2"> · </span>{freeText}
        </p>
        {tools && <div className="mt-3 flex flex-wrap items-center gap-1.5">{tools}</div>}
      </li>
    );
  }
  return (
    <tr>
      <td className={`${td("first")} font-bold whitespace-nowrap`}>{r.name}</td>
      <td className={`${td()} whitespace-nowrap`}>{SHARING_LABEL[r.sharing]}</td>
      <td className={`${td()} whitespace-nowrap tabular-nums`}>
        <span className="font-semibold">{rupees(r.rent)}</span>
        {r.deposit != null && <span className="block text-xs text-muted-2">{rupees(r.deposit)} deposit</span>}
      </td>
      <td className={`${td()} whitespace-nowrap tabular-nums`}>{freeText}</td>
      <td className={`${td()} whitespace-nowrap`}>
        {online}
        {left}
      </td>
      <td className={td("last")}>{tools && <RowButtons>{tools}</RowButtons>}</td>
    </tr>
  );
}

function Floor({ d, floor, rooms, onDone }: { d: FieldBuildingDetail; floor: number; rooms: FieldRoom[]; onDone: Reload }) {
  const act = useAction();
  const locked = d.building.handedOver;
  const free = rooms.reduce((n, r) => n + r.freeBeds, 0);
  // A table needs 42rem; a phone has about 22. Below that the rooms are cards, not a table to scroll sideways.
  const [box, wide] = useWide(42);
  return (
    <section className="admin-card mb-4 overflow-hidden rounded-2xl">
      <CardHead
        title={floorLabel(floor)}
        icon={Layers}
        right={
          <span className="flex items-center gap-3">
            <span className="text-xs text-muted-2 tabular-nums">{rooms.length} {rooms.length === 1 ? "room" : "rooms"} · {free} free</span>
            {!locked && (
              <ConfirmButton
                size="xs"
                confirmText={`Yes, delete ${rooms.length === 1 ? "it" : `all ${rooms.length}`}`}
                disabled={act.busy}
                onConfirm={() => void act.run(async () => onDone(await adminFetch<FieldBuildingDetail>(`${buildingApi(d.building.id)}/rooms?floor=${floor}`, { method: "DELETE" })), "Floor removed.")}
              >
                Delete floor
              </ConfirmButton>
            )}
          </span>
        }
      />
      {act.error && <p role="alert" className="px-5 pt-3 text-sm font-semibold text-brand-dark">{act.error}</p>}
      <div ref={box}>
        {wide ? (
          <Table head={["Room", "Size", "Rent", "Free now", "Online", ""]} min="42rem">
            {rooms.map((r) => (
              <RoomRow key={r.id} r={r} locked={locked} onDone={onDone} />
            ))}
          </Table>
        ) : (
          <ul className="divide-y divide-ink/[0.07]">
            {rooms.map((r) => (
              <RoomRow key={r.id} card r={r} locked={locked} onDone={onDone} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default function FieldBuilding() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: loaded, error, loading, reload } = useAdminGet<FieldBuildingDetail>(buildingApi(id), { keepPrevious: false });
  // Every change answers with the property as it now is.
  const [changed, setChanged] = useState<FieldBuildingDetail | null>(null);
  const data = changed ?? loaded;
  // A saved or deleted room's row is redrawn or gone, taking its own note along: say it once above the rooms.
  const [roomsSavedAt, setRoomsSavedAt] = useState<number | null>(null);
  const roomsChanged = (next: FieldBuildingDetail) => {
    setChanged(next);
    setRoomsSavedAt(Date.now());
  };
  const act = useAction();
  const del = useAction();
  const b = data?.building;
  const owner = data?.owner;
  const locked = !!b?.handedOver;
  const call = (path: string, method: "POST" | "PUT", body: Record<string, unknown> | undefined, ok: string) =>
    act.run(async () => setChanged(await adminFetch<FieldBuildingDetail>(`${buildingApi(id)}${path}`, { method, body })), ok);
  return (
    <>
      <PageHeader title={b?.name ?? "Property"} description="A property the team added for an owner, with its floors, rooms and beds." />
      <Link href={owner ? ownerHref(owner.id) : FIELD} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden />
        {owner ? owner.name : "Add properties"}
      </Link>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t open this property: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={2} />
      ) : (
        data && b && owner && (
          <>
            <div className="mb-4 grid items-start gap-4 lg:grid-cols-2">
              <Panel icon={Building2} title="This property" right={locked ? <Pill tone="blue">With the owner</Pill> : b.onlineRooms > 0 ? <Pill tone="green">Online</Pill> : <Pill tone="gray">Not online</Pill>}>
                <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_1fr]">
                  <dt className="text-muted-2">Owner</dt>
                  <dd className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Link href={ownerHref(owner.id)} className="font-bold">{owner.name}</Link>
                    <PhoneLink phone={owner.phone} />
                  </dd>
                  <dt className="text-muted-2">Kind</dt>
                  <dd>{KIND_LABEL[b.kind]}</dd>
                  <dt className="text-muted-2">Place</dt>
                  <dd>{b.locality}, {b.city}</dd>
                  <dt className="text-muted-2">Rooms</dt>
                  <dd className="tabular-nums">{b.rooms} <span className="text-muted-2">· {b.beds} beds · {b.freeBeds} free · {b.onlineRooms} online</span></dd>
                </dl>
                {locked && (
                  <p className="mt-3 max-w-[60ch] text-sm text-muted-2">
                    This property is in {owner.name}’s own account now. They manage its rooms and tenants from Manage. <Link href={`/buildings/${encodeURIComponent(id)}`} className="font-bold">Open it under PGs & buildings</Link>
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {!locked && <ButtonLink href={`${buildingHref(id)}/edit`} size="sm" variant="neutral"><Pencil aria-hidden /> Edit details</ButtonLink>}
                  {data.link && (
                    <>
                      <a href={listingUrl(data.link)} target="_blank" rel="noreferrer noopener" className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border-[1.5px] border-border bg-white px-3.5 text-[13px] font-bold text-ink no-underline hover:border-input">
                        <ExternalLink className="size-4" aria-hidden /> View on easystay.in<span className="sr-only"> (new tab)</span>
                      </a>
                      <ButtonLink href={`${buildingHref(id)}/board`} size="sm"><Printer aria-hidden /> To-Let board</ButtonLink>
                    </>
                  )}
                  {!locked && b.expiredRooms > 0 && (
                    <Button size="sm" variant="soft" loading={act.busy} onClick={() => void call("/repost", "POST", undefined, "Live for another 15 days.")}>
                      Repost {b.expiredRooms} expired
                    </Button>
                  )}
                </div>
                {!data.link && !locked && <p className="mt-2 text-xs text-muted-2">The website link and To-Let board appear once a room with a free bed is online.</p>}
                {b.rooms > 0 && b.onlineRooms + b.expiredRooms > 0 && (
                  <div className="mt-4 border-t border-ink/[0.07] pt-4">
                    {/* Giving the tick asks how the place was confirmed; taking it off is one step. */}
                    <TickSwitch
                      on={b.verified}
                      about="The green tick beside its name on easystay.in, for all its rooms."
                      save={async (body) => setChanged(await adminFetch<FieldBuildingDetail>(`${buildingApi(id)}/verified`, { method: "PUT", body }))}
                    />
                  </div>
                )}
                <Note error={act.error} done={act.done} />
              </Panel>
              {data.link ? (
                <WebsiteLinkCard l={data.link} />
              ) : (
                <Panel icon={BedDouble} title="Next: add its rooms">
                  <p className="max-w-[60ch] text-sm text-muted-2">
                    Choose a floor, the first room number and how many rooms are alike. Say how many beds are free in each: rooms with a free bed go online, and seekers see them floor by floor on the property’s page.
                  </p>
                </Panel>
              )}
            </div>

            <Flash>{roomsSavedAt && `Rooms saved at ${new Date(roomsSavedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}. The property’s page shows the change within a minute.`}</Flash>
            {data.floors.map((f) => (
              <Floor key={f.floor} d={data} floor={f.floor} rooms={f.rooms} onDone={roomsChanged} />
            ))}

            {!locked && (
              <Panel icon={Plus} title={b.rooms === 0 ? "Add the first rooms" : "Add rooms or a floor"}>
                <AddRooms d={data} onDone={setChanged} />
              </Panel>
            )}

            {!locked && (
              <Panel icon={Trash2} title="Delete">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="max-w-[60ch] text-sm text-muted-2">Removes the property with every floor and room, their pages on easystay.in and its photos, for good.</p>
                  <ConfirmButton
                    confirmText="Yes, delete permanently"
                    disabled={del.busy}
                    onConfirm={() =>
                      void del.run(async () => {
                        await adminFetch(buildingApi(id), { method: "DELETE" });
                        router.push(ownerHref(owner.id));
                      }, "Deleted.")
                    }
                  >
                    Delete property
                  </ConfirmButton>
                </div>
                <Note error={del.error} />
              </Panel>
            )}
          </>
        )
      )}
    </>
  );
}
