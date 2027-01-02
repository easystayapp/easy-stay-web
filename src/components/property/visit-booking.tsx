"use client";

import { CalendarCheck, CalendarClock, CalendarPlus, Clock3, Info } from "lucide-react";
import { useMemo, useState } from "react";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorNote } from "@/components/ui/primitives";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { cx } from "@/lib/client/cx";
import { formatPhone } from "@/lib/domain/format";
import { onRadioGroupKeyDown, radioTabStop } from "@/hooks/roving-radio";
import { type Visit, slotLabel, visitIsOpen } from "@/lib/manage/community";
import { VISIT_SLOT_OPTIONS, offeredVisitSlots } from "@/lib/manage/models";
import { type SeekerMove, VisitError, moveVisit, requestVisit } from "@/lib/visits/client";
import type { PropertyDetail } from "@/types/api";
import { Dictation } from "@/components/ui/voice-button";
import { InfoNote } from "@/components/stay/parts";
import { SlideThumb } from "@/components/ui/slide-thumb";
import { visitDayMonth, visitDayText, visitDays, visitEndsAtIST, visitWeekday } from "./visit-days";

/** Kept on this device until the connection is back: something to say, not a failure to try again. */
const visitPending = (e: unknown): e is VisitError => e instanceof VisitError && e.kind === "pending";

/*
 * The sheets of visit booking. They write to Firestore, so the listing page loads this file on
 * demand (next/dynamic); what it needs up front (the visit's state, the button's words) is in
 * ./visit-state, and the days and times (India's, whatever the phone's zone) in ./visit-days.
 */

/* ------------------------------------------------------------ status card */

const STATUS: Record<"REQUESTED" | "ACCEPTED" | "RESCHEDULED", { title: string; note: string; icon: typeof Clock3; tone: string }> = {
  REQUESTED: { title: "Visit requested", note: "Waiting for the owner to confirm. We’ll notify you, and your visit stays here on the listing.", icon: Clock3, tone: "bg-warn-bg text-warn" },
  ACCEPTED: { title: "Visit confirmed", note: "The owner expects you. Call or WhatsApp them if your plans change.", icon: CalendarCheck, tone: "bg-ok-bg text-ok" },
  RESCHEDULED: { title: "The owner suggested another time", note: "Take this time, or cancel and book another.", icon: CalendarClock, tone: "bg-info-bg text-info" },
};

/** Where an open visit stands, and what the seeker can do: cancel, take the suggested time, or say they went. */
export function VisitStatus({ v, propertyId }: { v: Visit; propertyId: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState<SeekerMove | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  if (!visitIsOpen(v)) return null;
  const s = STATUS[v.status as keyof typeof STATUS];
  const Icon = s.icon;
  const over = visitEndsAtIST(v) <= now;

  const move = async (m: SeekerMove) => {
    if (busy) return;
    setBusy(m);
    setPending(null);
    try {
      await moveVisit(propertyId, m);
      toast(m === "cancel" ? "Visit cancelled" : m === "accept" ? "Visit confirmed for the new time" : "Thanks. You can rate this place now");
      setCancelling(false);
    } catch (e) {
      if (visitPending(e)) {
        setPending(e.message);
        setCancelling(false);
      } else toast(e instanceof Error ? e.message : "Something went wrong. Try again.", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4 glass-inset rounded-2xl p-4">
      <div className="flex items-start gap-4">
        <span className={cx("grid size-9 shrink-0 place-items-center rounded-xl", s.tone)}>
          <Icon aria-hidden className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-extrabold">{s.title}</p>
          <p className="text-sm font-bold text-ink">
            {visitDayText(v.date)} · {slotLabel(v.slot)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{over && v.status === "ACCEPTED" ? "Did you go? Let the owner know." : s.note}</p>
        </div>
      </div>
      {pending && <InfoNote className="bg-white">{pending}</InfoNote>}
      {cancelling ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Cancel this visit?</span>
          <Button size="sm" variant="destructive" loading={busy === "cancel"} onClick={() => move("cancel")}>
            Yes, cancel
          </Button>
          <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setCancelling(false)}>
            Keep it
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {v.status === "RESCHEDULED" && (
            <Button size="sm" loading={busy === "accept"} onClick={() => move("accept")}>
              Take this time
            </Button>
          )}
          {v.status === "ACCEPTED" && over && (
            <Button size="sm" loading={busy === "visited"} onClick={() => move("visited")}>
              I visited
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => setCancelling(true)}>
            {v.status === "REQUESTED" ? "Cancel request" : "Cancel visit"}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The status card in a dialog, for the phone's action bar. */
export function VisitStatusDialog({ v, p, onClose }: { v: Visit; p: PropertyDetail; onClose: () => void }) {
  return (
    <AppDialog open onClose={onClose} title="Your visit" description={p.title}>
      <div className="mt-4">
        <VisitStatus v={v} propertyId={p.id} />
      </div>
    </AppDialog>
  );
}

/* ---------------------------------------------------------------- booking */

/** Pick a day and one of the owner's visit times; the owner confirms or suggests another. */
export function BookVisitDialog({ p, onClose }: { p: PropertyDetail; onClose: () => void }) {
  const { me } = useAuth();
  const toast = useToast();
  // "Now" is fixed while the dialog is open so times don't vanish under the finger.
  const [now] = useState(() => Date.now());
  // The listing's times, or any time 8 AM – 8 PM (also when an older server sent none).
  const offered = useMemo(() => offeredVisitSlots(p.visitSlots), [p.visitSlots]);
  // India's days and times, whatever zone the phone is set to: the owner reads the visit there.
  const days = useMemo(() => visitDays(offered, now), [now, offered]);
  const slots = VISIT_SLOT_OPTIONS.filter((s) => offered.includes(s));
  const [day, setDay] = useState(() => days.find((x) => x.slots.length)?.at ?? null);
  const [slot, setSlot] = useState<string | null>(null);
  const [name, setName] = useState(me?.displayName ?? "");
  const [phone, setPhone] = useState(me?.phone ? formatPhone(me.phone) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The request is queued on this device: the form is done with, and this is said in its place.
  const [pending, setPending] = useState<string | null>(null);
  const chosen = days.find((x) => x.at === day);
  const pickDay = (x: (typeof days)[number]) => {
    setDay(x.at);
    if (slot && !x.slots.includes(slot)) setSlot(null);
  };
  // One tab stop per group; the arrow keys move between the options that can be chosen.
  const dayStop = radioTabStop(days.map((x) => x.slots.length > 0), days.findIndex((x) => x.at === day));
  const slotStop = radioTabStop(slots.map((s) => !!chosen?.slots.includes(s)), slots.findIndex((s) => s === slot));

  const send = async () => {
    if (busy) return;
    setError(null);
    if (!chosen || !slot) return setError("Pick a day and a time.");
    if (!name.trim()) return setError("Add your name so the owner knows who’s coming.");
    setBusy(true);
    try {
      await requestVisit({
        propertyId: p.id,
        ownerId: p.ownerId,
        propertyName: p.title,
        date: chosen.at,
        slot,
        seekerName: name,
        seekerPhone: phone,
        note,
      });
      toast("Visit requested. The owner will confirm");
      onClose();
    } catch (e) {
      if (visitPending(e)) setPending(e.message);
      else setError(e instanceof VisitError ? e.message : "Couldn’t send your request. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const open = days.some((x) => x.slots.length);
  return (
    <AppDialog open onClose={onClose} title="Book a visit" description={p.title} wide>
      {pending ? (
        <div className="mt-4 flex flex-col gap-4">
          <InfoNote>{pending}</InfoNote>
          <Button variant="neutral" block onClick={onClose}>
            Done
          </Button>
        </div>
      ) : !open ? (
        <p className="mt-4 text-sm text-muted-foreground">No visit times are free in the next two weeks. Call or WhatsApp the owner to find a time.</p>
      ) : (
        <div className="mt-4 flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-extrabold">Which day?</span>
            <div
              role="radiogroup"
              aria-label="Visit day"
              onKeyDown={(e) => onRadioGroupKeyDown(e, (i) => pickDay(days[i]))}
              className="relative -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
            >
              <SlideThumb className="thumb-brand z-[1] rounded-xl" />
              {days.map((x, i) => {
                const on = x.at === day;
                return (
                  <button
                    key={x.at}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={i === dayStop ? 0 : -1}
                    disabled={!x.slots.length}
                    onClick={() => pickDay(x)}
                    className={cx(
                      "flex h-14 w-[58px] shrink-0 flex-col items-center justify-center rounded-xl border-[1.5px] text-sm leading-tight transition-colors disabled:opacity-40",
                      on ? "thumb-on-brand relative z-[2] border-transparent font-bold text-white" : "border-line bg-white font-semibold text-ink hover:border-input",
                    )}
                  >
                    <span>{i === 0 ? "Today" : i === 1 ? "Tmrw" : visitWeekday(x.at)}</span>
                    {i > 1 && <span className={cx("text-sm", on ? "text-white/85" : "text-muted-foreground")}>{visitDayMonth(x.at)}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-extrabold">What time?</span>
            <div
              role="radiogroup"
              aria-label="Visit time"
              onKeyDown={(e) => onRadioGroupKeyDown(e, (i) => setSlot(slots[i]))}
              className="relative grid grid-cols-2 gap-2 sm:grid-cols-3"
            >
              <SlideThumb className="thumb-brand z-[1] rounded-[10px]" />
              {slots.map((s, i) => {
                const ok = !!chosen?.slots.includes(s);
                const on = slot === s;
                return (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={i === slotStop ? 0 : -1}
                    disabled={!ok}
                    onClick={() => setSlot(on ? null : s)}
                    className={cx(
                      "h-10 rounded-[10px] border-[1.5px] px-1 text-sm transition-colors disabled:opacity-35",
                      on ? "thumb-on-brand relative z-[2] border-transparent font-bold text-white" : "border-line bg-white font-semibold text-ink hover:border-input",
                    )}
                  >
                    {slotLabel(s)}
                  </button>
                );
              })}
            </div>
            {chosen && slot && (
              <span className="flex items-center gap-2 text-sm font-bold text-ok">
                <CalendarCheck aria-hidden className="size-4" />
                {visitDayText(chosen.at)}, {slotLabel(slot)} · the owner confirms or suggests another time
              </span>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="visit-name" className="text-sm font-extrabold">Your name</Label>
              <Input id="visit-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="visit-phone" className="text-sm font-extrabold">
                Phone <span className="font-semibold text-muted-foreground">(optional)</span>
              </Label>
              <Input id="visit-phone" type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="visit-note" className="text-sm font-extrabold">
              Note for the owner <span className="font-semibold text-muted-foreground">(optional)</span>
            </Label>
            <Dictation value={note} onChange={setNote} maxLength={300}>
              <Textarea id="visit-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} className="min-h-16" placeholder="Coming with a friend, need parking…" />
            </Dictation>
          </div>

          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <Info aria-hidden className="mt-px size-3.5 shrink-0" />
            Your phone number is shared with the owner only if you add it. Never pay a token amount before visiting.
          </p>

          {error && <ErrorNote>{error}</ErrorNote>}
          <Button size="lg" block loading={busy} onClick={send}>
            {!busy && <CalendarPlus aria-hidden className="size-5" />}
            Request visit
          </Button>
        </div>
      )}
    </AppDialog>
  );
}
