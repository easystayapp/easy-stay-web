"use client";

import { KeyRound, Mail, Plus, Trash2, UsersRound, UtensilsCrossed, Wifi } from "lucide-react";
import { useEffect, useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, Field, Pill, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  EMAIL_PATTERN,
  EMPTY_HOUSE,
  type HouseInfo,
  type HouseWifi,
  MAX_CARETAKER_INVITES,
  MAX_HOUSE_CONTACTS,
  MAX_HOUSE_RULES,
  MAX_HOUSE_WIFIS,
  MAX_WIFI_TEXT,
  UPI_ID_PATTERN,
  cleanHouseInfo,
  houseInfoValid,
  menuIsEmpty,
} from "@/lib/manage/extras";
import type { Building } from "@/lib/manage/models";
import { useManage, useManageAction } from "./manage-context";
import { PlanLocked } from "./plan-gate";
import { Dictation } from "@/components/ui/voice-button";
import { GateTimeField } from "./time-field";
import { floorLabel } from "./ui";

const Row = ({ title, children, action }: { title: string; children: React.ReactNode; action: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4">
    <span className="min-w-0 flex-1 basis-64 text-sm">
      <span className="block font-bold">{title}</span>
      <span className="block max-w-[60ch] text-muted-2">{children}</span>
    </span>
    {action}
  </div>
);

/** What the building's tenants see in the app: where to pay, the Wi-Fi and house rules, the menu. */
export function ForTenantsCard({ building }: { building: Building }) {
  const { repo, owns } = useManage();
  /** Where rent goes is the owner's alone; a caretaker doesn't see or change it. */
  const mine = owns(building);
  const [upi, setUpi] = useState<string | null | undefined>(undefined);
  const [house, setHouse] = useState<HouseInfo | undefined>(undefined);
  const [open, setOpen] = useState<"upi" | "house" | null>(null);

  useEffect(() => {
    let stale = false;
    if (mine) void repo.upiId(building.id).then((v) => !stale && setUpi(v), () => !stale && setUpi(null));
    void repo.houseInfo(building.id).then((v) => !stale && setHouse(v), () => !stale && setHouse(EMPTY_HOUSE));
    return () => {
      stale = true;
    };
  }, [repo, building.id, mine]);

  const houseFacts = house ? [house.wifis.length > 0 && (house.wifis.length === 1 ? "Wi-Fi" : `${house.wifis.length} Wi-Fi networks`), house.gateTime && "gate time", house.rules && "house rules", house.contacts.length > 0 && `${house.contacts.length} ${house.contacts.length === 1 ? "number" : "numbers"}`].filter(Boolean) : [];

  return (
    <section className="admin-card mb-4 rounded-2xl">
      <CardHead title={mine ? "For your tenants" : "For the tenants"} icon={Wifi} right={<span className="text-xs text-muted-2">Shown in the EasyStay app</span>} />
      <div className="divide-y divide-ink/[0.07]">
        {mine && (
          <Row title="UPI ID for rent" action={<Button size="sm" variant="neutral" disabled={upi === undefined} onClick={() => setOpen("upi")}>{upi ? "Change" : "Add UPI ID"}</Button>}>
            {upi === undefined ? "Loading…" : upi ? <><span className="font-semibold text-ink">{upi}</span>. Tenants on the app see “Pay rent” and report each payment for you to confirm.</> : "Not set. Add it and tenants on the app can pay rent by UPI straight to you."}
          </Row>
        )}
        <Row title="House info" action={<Button size="sm" variant="neutral" disabled={house === undefined} onClick={() => setOpen("house")}>{houseFacts.length ? "Edit" : "Add house info"}</Button>}>
          {house === undefined ? "Loading…" : houseFacts.length ? `Tenants living here see the ${houseFacts.join(", ")}.` : "Wi-Fi name and password, gate time, house rules and important numbers, for tenants living here now."}
        </Row>
        {building.food && (
          <Row title="Weekly food menu" action={<ButtonLink href={`/manage/properties/${building.id}/menu`} size="sm" variant="neutral"><UtensilsCrossed aria-hidden /> {menuIsEmpty(building.foodMenu) ? "Add menu" : "Edit menu"}</ButtonLink>}>
            {menuIsEmpty(building.foodMenu) ? "Not set. The menu shows to tenants and on this property’s listings." : "Shown to tenants and on this property’s listings."}
          </Row>
        )}
      </div>
      {open === "upi" && <UpiDialog building={building} current={upi ?? ""} onClose={() => setOpen(null)} onSaved={setUpi} />}
      {open === "house" && house && <HouseDialog building={building} current={house} onClose={() => setOpen(null)} onSaved={setHouse} />}
    </section>
  );
}

function UpiDialog({ building, current, onClose, onSaved }: { building: Building; current: string; onClose: () => void; onSaved: (v: string | null) => void }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const [value, setValue] = useState(current);
  const v = value.trim();
  const valid = v === "" || UPI_ID_PATTERN.test(v);
  const save = async () => {
    if (!valid) return;
    if (await run(() => repo.saveUpiId(building.id, v), v === "" ? "UPI ID removed." : "UPI ID saved.")) {
      onSaved(v === "" ? null : v);
      onClose();
    }
  };
  return (
    <AppDialog open onClose={onClose} title="UPI ID for rent" description={`${building.name}. Rent goes straight to this UPI ID; EasyStay never holds the money.`}>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="UPI ID" hint={valid ? "Like name@bank. Leave empty to remove it: tenants then don’t see “Pay rent”." : "A UPI ID looks like name@bank."}>
          <input className={field} autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="name@bank" value={value} aria-invalid={!valid || undefined} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={!valid || v === current}>Save</Button>
        </div>
      </form>
    </AppDialog>
  );
}

const NEW_WIFI: HouseWifi = { floor: null, name: "", password: "" };

/** An id for one editable row, made when the row is: the row keeps its inputs (and the cursor) when a row above it is removed. */
let rowSeq = 0;
const rowId = () => ++rowSeq;

function HouseDialog({ building, current, onClose, onSaved }: { building: Building; current: HouseInfo; onClose: () => void; onSaved: (v: HouseInfo) => void }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  // A blank Wi-Fi row to fill in; blank rows are dropped on save.
  const [h, setH] = useState<HouseInfo>(current.wifis.length > 0 ? current : { ...current, wifis: [NEW_WIFI] });
  // One id a row, in step with h.wifis and h.contacts.
  const [wifiIds, setWifiIds] = useState(() => h.wifis.map(rowId));
  const [contactIds, setContactIds] = useState(() => h.contacts.map(rowId));
  const set = (patch: Partial<HouseInfo>) => setH((x) => ({ ...x, ...patch }));
  const clean = cleanHouseInfo(h);
  const valid = houseInfoValid(clean);
  const save = async () => {
    if (!valid) return;
    if (await run(() => repo.saveHouseInfo(building, clean), "House info saved.")) {
      onSaved(clean);
      onClose();
    }
  };
  const setContact = (i: number, patch: Partial<HouseInfo["contacts"][number]>) => set({ contacts: h.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setWifi = (i: number, patch: Partial<HouseWifi>) => set({ wifis: h.wifis.map((w, j) => (j === i ? { ...w, ...patch } : w)) });
  // The building's floors, and any floor a network is already marked for (the layout may have changed since).
  const floors = [...new Set([...building.floors.map((f) => f.floor), ...h.wifis.flatMap((w) => (w.floor === null ? [] : [w.floor]))])].sort((a, b) => a - b);
  const floorOptions = [["", "All floors"] as const, ...floors.map((f) => [String(f), floorLabel(f)] as const)];

  return (
    <AppDialog open onClose={onClose} title="House info" description={`${building.name}. Only tenants living here now can read it.`} wide>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-bold text-ink">Wi-Fi</legend>
          <ul className="space-y-2">
            {h.wifis.map((w, i) => (
              <li key={wifiIds[i] ?? `new-${i}`} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                {floors.length > 0 && (
                  <Select aria-label={`Floor of Wi-Fi ${i + 1}`} className="w-full sm:w-36 sm:shrink-0" value={w.floor === null ? "" : String(w.floor)} options={floorOptions} onChange={(v) => setWifi(i, { floor: v === "" ? null : Number(v) })} />
                )}
                <input className={`${field} min-w-0 flex-1`} aria-label={`Wi-Fi ${i + 1} name`} placeholder="Wi-Fi name" maxLength={MAX_WIFI_TEXT} autoComplete="off" value={w.name} onChange={(e) => setWifi(i, { name: e.target.value })} />
                <input className={`${field} min-w-0 flex-1`} aria-label={`Wi-Fi ${i + 1} password`} placeholder="Password" maxLength={MAX_WIFI_TEXT} autoComplete="off" spellCheck={false} value={w.password} onChange={(e) => setWifi(i, { password: e.target.value })} />
                <Button size="icon-sm" variant="ghost" aria-label={`Remove Wi-Fi ${i + 1}`} onClick={() => {
                  set({ wifis: h.wifis.filter((_, j) => j !== i) });
                  setWifiIds((ids) => ids.filter((_, j) => j !== i));
                }}><Trash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
          {h.wifis.length < MAX_HOUSE_WIFIS && (
            <Button size="xs" variant="ghost" className="mt-2" onClick={() => {
              set({ wifis: [...h.wifis, NEW_WIFI] });
              setWifiIds((ids) => [...ids, rowId()]);
            }}><Plus aria-hidden /> Add Wi-Fi</Button>
          )}
          <span className="mt-1 block text-xs text-muted-2">
            {floors.length > 0 ? "One per floor if each has its own: tenants see their floor’s first. " : ""}The EasyStay app shows only the first network.
          </span>
        </fieldset>
        {/* Not a <Field>: a label around the picker, the note and Remove would send every tap to the picker. */}
        <div className="sm:col-span-2">
          <span className="mb-1 block text-xs font-bold text-ink">Gate closes at</span>
          <GateTimeField text={h.gateTime} onChange={(gateTime) => set({ gateTime })} />
          <span className="mt-1 block text-xs text-muted-2">Tenants see the time, and the note if you add one.</span>
        </div>
        <Field label="House rules" hint={`${h.rules.length} of ${MAX_HOUSE_RULES} characters.`} className="sm:col-span-2">
          <Dictation value={h.rules} onChange={(rules) => set({ rules })} maxLength={MAX_HOUSE_RULES}>
            <textarea className={`${field} h-28 py-2`} maxLength={MAX_HOUSE_RULES} value={h.rules} onChange={(e) => set({ rules: e.target.value })} />
          </Dictation>
        </Field>
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-xs font-bold text-ink">Important numbers</legend>
          <ul className="space-y-2">
            {h.contacts.map((c, i) => (
              <li key={contactIds[i] ?? `new-${i}`} className="flex items-center gap-2">
                <input className={field} aria-label={`Who number ${i + 1} is`} placeholder="Warden, cook, plumber…" maxLength={40} value={c.label} onChange={(e) => setContact(i, { label: e.target.value })} />
                <input className={`${field} tabular-nums`} aria-label={`Phone number ${i + 1}`} placeholder="Phone" inputMode="tel" maxLength={20} value={c.phone} onChange={(e) => setContact(i, { phone: e.target.value })} />
                <Button size="icon-sm" variant="ghost" aria-label={`Remove number ${i + 1}`} onClick={() => {
                  set({ contacts: h.contacts.filter((_, j) => j !== i) });
                  setContactIds((ids) => ids.filter((_, j) => j !== i));
                }}><Trash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
          {h.contacts.length < MAX_HOUSE_CONTACTS && (
            <Button size="xs" variant="ghost" className="mt-2" onClick={() => {
              set({ contacts: [...h.contacts, { label: "", phone: "" }] });
              setContactIds((ids) => [...ids, rowId()]);
            }}><Plus aria-hidden /> Add a number</Button>
          )}
          {!valid && <p className="mt-2 text-xs font-semibold text-brand-dark">Each number needs a name and at least 10 digits.</p>}
        </fieldset>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={!valid}>Save</Button>
        </div>
      </form>
    </AppDialog>
  );
}

/** People who manage this property for the owner: invited by email, they accept in the EasyStay app. */
export function CaretakersCard({ building }: { building: Building }) {
  const { repo, plan, email } = useManage();
  const { busy, run } = useManageAction();
  const [value, setValue] = useState("");
  const e = value.trim().toLowerCase();
  const people = Object.entries(building.caretakers);
  const full = building.caretakerEmails.length >= MAX_CARETAKER_INVITES;
  const problem = e === "" ? null : !EMAIL_PATTERN.test(e) ? "Enter an email address." : e === email ? "That is your own email." : building.caretakerEmails.includes(e) ? "Already invited." : null;

  const invite = async () => {
    if (e === "" || problem) return;
    if (await run(() => repo.inviteCaretaker(building, e, email), `${e} invited. They accept it in the EasyStay app or under Caretaker invites here, signed in with that email.`)) setValue("");
  };

  return (
    <section id="caretakers" className="admin-card mb-4 scroll-mt-24 rounded-2xl">
      <CardHead
        title="Caretakers"
        icon={UsersRound}
        right={
          !plan.teamOn ? (
            <Pill>Pro</Pill>
          ) : people.length + building.caretakerEmails.length > 0 ? (
            <span className="text-xs text-muted-2">{[people.length > 0 ? `${people.length} with access` : "", building.caretakerEmails.length > 0 ? `${building.caretakerEmails.length} invited` : ""].filter(Boolean).join(" · ")}</span>
          ) : undefined
        }
      />
      {!plan.teamOn && (
        <div className="px-4 pt-4">
          <PlanLocked feature="Caretakers" team />
        </div>
      )}
      <div className="space-y-4 p-5 text-sm">
        <p className="max-w-[65ch] text-muted-2">
          A caretaker can add tenants, mark rent paid, answer complaints and put rooms online for this property. They can’t see your other properties, delete this one or change your plan.
          Someone living in a place as a tenant on EasyStay can’t be a caretaker.
        </p>
        {people.length + building.caretakerEmails.length > 0 && (
          <ul className="divide-y divide-ink/[0.07] rounded-xl border border-ink/[0.07] bg-white/50">
            {people.map(([uid, name]) => (
              <li key={uid} className="flex items-center gap-3 px-3 py-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-blush text-xs font-bold text-brand-dark" aria-hidden>
                  {(name || "C").trim().charAt(0).toUpperCase()}
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate font-semibold">{name || "Caretaker"}</span>
                  <Pill tone={plan.teamOn ? "green" : "gray"}>{plan.teamOn ? "Has access" : "Paused"}</Pill>
                </span>
                <span className="shrink-0">
                  <ConfirmButton size="xs" confirmText="Yes, remove" disabled={busy} onConfirm={() => void run(() => repo.removeCaretaker(building, uid), `${name || "Caretaker"} no longer has access.`)}>Remove</ConfirmButton>
                </span>
              </li>
            ))}
            {building.caretakerEmails.map((mail) => (
              <li key={mail} className="flex items-center gap-3 px-3 py-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-warn-bg text-warn" aria-hidden>
                  <Mail className="size-3.5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 truncate font-semibold" title={mail}>{mail}</span>
                  <Pill tone="amber">Invited</Pill>
                </span>
                <Button size="xs" variant="neutral" className="shrink-0" loading={busy} onClick={() => void run(() => repo.cancelCaretakerInvite(building, mail), "Invite cancelled.")}>Cancel invite</Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex flex-wrap items-start gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            void invite();
          }}
        >
          <label className="min-w-0 flex-1 basis-64">
            <span className="sr-only">Caretaker’s email</span>
            <input className={field} type="email" autoComplete="off" placeholder="Caretaker’s email address" disabled={!plan.teamOn || full} value={value} aria-invalid={problem ? true : undefined} onChange={(ev) => setValue(ev.target.value)} />
            <span className="mt-1 block text-xs text-muted-2">{problem ?? (full ? `Up to ${MAX_CARETAKER_INVITES} invites can wait at a time.` : "The email they sign in to EasyStay with.")}</span>
          </label>
          <Button type="submit" size="sm" loading={busy} disabled={!plan.teamOn || full || e === "" || problem !== null}><KeyRound aria-hidden /> Invite</Button>
        </form>
      </div>
    </section>
  );
}
