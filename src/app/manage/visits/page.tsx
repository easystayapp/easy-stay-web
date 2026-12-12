"use client";

import { CalendarClock, Hourglass } from "lucide-react";
import { useState } from "react";
import { CardHead, ConfirmButton, Field, Pill, Segmented, field } from "@/components/admin/ui";
import { OwnerOnly } from "@/components/manage/caretaking";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { useView } from "@/components/manage/parts";
import { Problem, RowButtons, Screen, Table, Toolbar, dateIN, fromDateInput, phoneHref, td, toDateInput } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { formatPhone } from "@/lib/domain/format";
import { VISIT_DAYS_AHEAD, type Visit, type VisitStatus, type WaitlistEntry, bookableSlots, slotLabel, visitEndsAt, visitIsOpen, visitNeedsAnswer, visitsNewestFirst, waitlists } from "@/lib/manage/community";
import { DAY_MS, type Listing } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";

const STATUS: Record<VisitStatus, { label: string; tone: "red" | "amber" | "green" | "gray" | "blue" }> = {
  REQUESTED: { label: "Waiting for you", tone: "red" },
  ACCEPTED: { label: "Confirmed", tone: "green" },
  RESCHEDULED: { label: "You suggested a time", tone: "amber" },
  DONE: { label: "Done", tone: "gray" },
  CANCELLED: { label: "Cancelled", tone: "gray" },
};
const VIEWS = ["upcoming", "past"] as const;
const weekday = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });

export default function Visits() {
  const { isOwner } = useManage();
  return (
    <Screen title="Visits & waitlist" description="People who asked to see a place, and people waiting for a space.">
      {(d) => (isOwner ? <Body d={d} /> : <OwnerOnly title="Visits reach the owner">Visit requests and the waitlist go to the owner of each place, who answers them.</OwnerOnly>)}
    </Screen>
  );
}

function Body({ d }: { d: Dashboard }) {
  const { visits, tools, uid, now } = useManage();
  const [view, setView] = useView(VIEWS, "upcoming");
  const [suggest, setSuggest] = useState<Visit | null>(null);
  const waiting = useLive<WaitlistEntry[]>((onData, onError) => tools.observeWaitlist(uid, onData, onError), `waitlist:${uid}`);
  const listings = new Map(d.units.flatMap((u) => (u.listing ? [[u.listing.id, u.listing] as const] : [])));
  const all = visitsNewestFirst(visits);
  const upcoming = all.filter((v) => visitIsOpen(v) && visitEndsAt(v) > now).sort((a, b) => Number(visitNeedsAnswer(b, now)) - Number(visitNeedsAnswer(a, now)) || a.date - b.date);
  const past = all.filter((v) => !upcoming.includes(v));
  const shown = view === "upcoming" ? upcoming : past;
  const lists = waitlists(waiting.data ?? [], now);

  return (
    <>
      <Toolbar>
        <Segmented label="Which visits" options={[["upcoming", `Upcoming (${upcoming.length})`], ["past", "Earlier"]] as const} value={view} onChange={setView} />
      </Toolbar>

      <section className="admin-card mb-4 overflow-hidden rounded-2xl">
        <CardHead title={view === "upcoming" ? "Visit requests" : "Earlier visits"} icon={CalendarClock} right={<span className="text-xs text-muted-2">{shown.length}</span>} />
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">
            {view === "upcoming" ? "No visits are booked. Seekers can ask for one from a listing that has visiting hours." : "No earlier visits."}
          </p>
        ) : (
          <div className="@container">
            <div className="hidden @[42rem]:block">
              <Table head={["Seeker", "When", "Listing", "Status", ...(view === "upcoming" ? ["Actions"] : [])]} min="42rem">
                {shown.map((v) => <TableRow key={v.id} v={v} open={view === "upcoming"} onSuggest={() => setSuggest(v)} />)}
              </Table>
            </div>
            <ul className="divide-y divide-ink/[0.07] text-sm @[42rem]:hidden">
              {shown.map((v) => <Row key={v.id} v={v} open={view === "upcoming"} onSuggest={() => setSuggest(v)} />)}
            </ul>
          </div>
        )}
      </section>

      <section className="admin-card overflow-hidden rounded-2xl">
        <CardHead title="Waitlist" icon={Hourglass} right={<span className="text-xs text-muted-2">{[...lists.values()].reduce((n, l) => n + l.length, 0)} waiting</span>} />
        {waiting.error ? (
          <p role="alert" className="p-4 text-sm font-semibold text-brand-dark">Couldn’t load the waitlist: {waiting.error}</p>
        ) : lists.size === 0 ? (
          <p className="p-4 text-sm text-muted-2">
            Nobody is waiting. When a listing shows as Full, seekers can join its waitlist; they are told, in the order they joined, when you put a space To-Let again.
          </p>
        ) : (
          <div className="@container">
            <div className="hidden @[40rem]:block">
              <Table head={["Listing", "Place in line", "Seeker", "Joined"]} min="38rem">
                {[...lists].flatMap(([listingId, people]) =>
                  people.map((w, i) => (
                    <tr key={w.id}>
                      <td className={`${td("first")} font-bold`}>{i === 0 ? (listings.get(listingId)?.name ?? "A listing") : <span className="sr-only">{listings.get(listingId)?.name ?? "A listing"}</span>}</td>
                      <td className={`${td()} tabular-nums`}>{i + 1} of {people.length}</td>
                      <td className={td()}>{w.name || "A seeker"}</td>
                      <td className={`${td("last")} whitespace-nowrap`}>{dateIN(w.joinedAt)}</td>
                    </tr>
                  )),
                )}
              </Table>
            </div>
            <ul className="divide-y divide-ink/[0.07] text-sm @[40rem]:hidden">
              {[...lists].map(([listingId, people]) => (
                <li key={listingId} className="px-4 py-3">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">{listings.get(listingId)?.name ?? "A listing"}</span>
                    <Pill tone="blue">{people.length} waiting</Pill>
                  </span>
                  <ol className="mt-2 space-y-1 text-xs text-muted-2">
                    {people.map((w, i) => (
                      <li key={w.id}><span className="font-semibold text-ink">{i + 1}. {w.name || "A seeker"}</span> · joined {dateIN(w.joinedAt)}</li>
                    ))}
                  </ol>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="border-t border-ink/[0.07] px-4 py-3 text-xs text-muted-2">
          Their numbers stay private until they contact you. <ButtonLink href="/manage/listings" size="xs" variant="ghost">My listings</ButtonLink>
        </p>
      </section>

      {suggest && <SuggestDialog v={suggest} listing={listings.get(suggest.propertyId) ?? null} onClose={() => setSuggest(null)} />}
    </>
  );
}

function Actions({ v, size, onSuggest }: { v: Visit; size: "sm" | "xs"; onSuggest: () => void }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const asked = v.status === "REQUESTED";
  return (
    <>
      {asked && <Button size={size} variant={size === "xs" ? "soft" : "primary"} loading={busy} onClick={() => void run(() => tools.acceptVisit(v), "Visit confirmed. The seeker is told.")}>Accept</Button>}
      <Button size={size} variant="neutral" disabled={busy} onClick={onSuggest}>Another time</Button>
      <ConfirmButton size={size} confirmText={asked ? "Yes, decline" : "Yes, cancel"} disabled={busy} onConfirm={() => void run(() => tools.cancelVisit(v), asked ? "Declined." : "Visit cancelled.")}>
        {asked ? "Decline" : "Cancel"}
      </ConfirmButton>
    </>
  );
}

const StatusPill = ({ v, now }: { v: Visit; now: number }) => {
  const missed = v.status === "REQUESTED" && visitEndsAt(v) <= now;
  return <Pill tone={missed ? "gray" : STATUS[v.status].tone}>{missed ? "Not answered" : STATUS[v.status].label}</Pill>;
};

function TableRow({ v, open, onSuggest }: { v: Visit; open: boolean; onSuggest: () => void }) {
  const { now } = useManage();
  return (
    <tr>
      <td className={td("first")}>
        <span className="block font-bold">{v.seekerName || "A seeker"}</span>
        {v.seekerPhone && <a href={phoneHref(v.seekerPhone)} className="text-xs font-semibold whitespace-nowrap">{formatPhone(v.seekerPhone)}</a>}
        {v.note && <span className="mt-1 block max-w-xs text-xs text-ink/80">“{v.note}”</span>}
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        {weekday(v.date)}
        <span className="block text-xs text-muted-2">{slotLabel(v.slot)}</span>
      </td>
      <td className={td()}>{v.propertyName || "A listing"}</td>
      <td className={`${td(open ? "mid" : "last")} whitespace-nowrap`}><StatusPill v={v} now={now} /></td>
      {open && <td className={td("last")}><RowButtons><Actions v={v} size="xs" onSuggest={onSuggest} /></RowButtons></td>}
    </tr>
  );
}

function Row({ v, open, onSuggest }: { v: Visit; open: boolean; onSuggest: () => void }) {
  const { now } = useManage();
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
      {/* A basis, so on a narrow screen the buttons drop below instead of squeezing the name. */}
      <span className="min-w-0 flex-1 basis-56">
        <span className="flex flex-wrap items-center gap-2 font-bold">
          {v.seekerName || "A seeker"}
          <StatusPill v={v} now={now} />
        </span>
        <span className="block">{weekday(v.date)}, {slotLabel(v.slot)}</span>
        <span className="block text-xs text-muted-2">
          {v.propertyName || "A listing"}
          {v.seekerPhone && <> · <a href={phoneHref(v.seekerPhone)} className="font-semibold">{formatPhone(v.seekerPhone)}</a></>}
        </span>
        {v.note && <span className="mt-1 block text-xs text-ink/80">“{v.note}”</span>}
      </span>
      {open && <span className="flex flex-wrap items-center gap-2"><Actions v={v} size="sm" onSuggest={onSuggest} /></span>}
    </li>
  );
}

/** Offers the seeker another day and one of the listing's visiting hours. They accept it or cancel. */
function SuggestDialog({ v, listing, onClose }: { v: Visit; listing: Listing | null; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const slots = listing?.visitSlots ?? [];
  // Starts on the first day from tomorrow that still has a free time, so there is something to pick straight away.
  const [date, setDate] = useState(() => {
    for (let i = 1; i <= VISIT_DAYS_AHEAD; i++) if (bookableSlots(slots, new Date(now + i * DAY_MS), now).length > 0) return toDateInput(now + i * DAY_MS);
    return toDateInput(now + DAY_MS);
  });
  const [slot, setSlot] = useState("");
  const day = fromDateInput(date);
  const inRange = day !== null && date >= toDateInput(now) && date <= toDateInput(now + VISIT_DAYS_AHEAD * DAY_MS);
  const free = day && inRange ? bookableSlots(slots, day, now) : [];
  // A day with one free time has nothing to choose between.
  const chosen = free.includes(slot) ? slot : free.length === 1 ? free[0] : "";
  const errors = {
    date: day !== null && !inRange ? `Choose a day from today up to ${VISIT_DAYS_AHEAD} days ahead.` : checked && day === null ? "Choose a day." : undefined,
    slot: checked && free.length > 0 && !chosen ? "Choose a time." : undefined,
  };
  const send = async () => {
    if (!day || !chosen) return refuse();
    if (await run(() => tools.suggestVisit(v, slots, day, chosen), "Suggested. The seeker accepts or cancels.")) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title="Suggest another time" description={`${v.seekerName || "The seeker"} asked for ${weekday(v.date)}, ${slotLabel(v.slot)}.`}>
      {slots.length === 0 ? (
        <div className="mt-5 grid gap-4">
          <p className="text-sm text-muted-2">This listing has no visiting hours now, so another time can’t be suggested. Add visiting hours to the listing, or call the seeker.</p>
          <div className="flex justify-end gap-2 border-t border-ink/[0.07] pt-4">
            <Button size="sm" variant="ghost" className="max-sm:flex-1" onClick={onClose}>Close</Button>
            {listing && <ButtonLink href={`/manage/listings/${listing.id}/edit`} size="sm" className="max-sm:flex-1">Edit the listing</ButtonLink>}
          </div>
        </div>
      ) : (
        <form
          ref={form}
          noValidate
          className="mt-5 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Field label="Day" hint={errors.date ? undefined : `Today or any of the next ${VISIT_DAYS_AHEAD} days.`}>
            <input type="date" className={field} value={date} min={toDateInput(now)} max={toDateInput(now + VISIT_DAYS_AHEAD * DAY_MS)} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date || undefined} />
            <Problem>{errors.date}</Problem>
          </Field>
          {day && inRange && (
            <fieldset>
              <legend className="mb-1 text-xs font-bold text-ink">Time on {weekday(day.getTime())}</legend>
              {free.length === 0 ? (
                <p className="rounded-xl border border-ink/10 bg-white/60 px-3 py-2.5 text-sm text-muted-2">None of the listing’s visiting hours are free that day. Choose another day.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {free.map((s) => (
                    <label
                      key={s}
                      className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-ink/10 bg-white/70 pr-3.5 pl-3 text-sm font-semibold text-ink/80 hover:bg-white has-[:checked]:border-brand/50 has-[:checked]:bg-blush has-[:checked]:text-brand-dark has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand has-[[data-invalid]]:border-destructive"
                    >
                      <input type="radio" name="visit-slot" className="peer sr-only" checked={s === chosen} onChange={() => setSlot(s)} data-invalid={errors.slot ? "" : undefined} />
                      <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-ink/25 bg-white peer-checked:border-brand peer-checked:bg-brand" aria-hidden>
                        <span className="size-1.5 rounded-full bg-white" />
                      </span>
                      {slotLabel(s)}
                    </label>
                  ))}
                </div>
              )}
              <Problem>{errors.slot}</Problem>
            </fieldset>
          )}
          <DialogActions onClose={onClose} busy={busy}>Suggest this time</DialogActions>
        </form>
      )}
    </AppDialog>
  );
}
