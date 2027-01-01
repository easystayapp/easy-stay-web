"use client";

import { BellRing, IndianRupee } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { CardHead, Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import type { RentMonth } from "@/lib/manage/extras";
import { MAX_PAY_NOTE, isActive, monthLabel, spaceTitle, unpaidMonths } from "@/lib/manage/models";
import { type Dashboard, findUnit } from "@/lib/manage/views";
import { DialogActions } from "./dialog-form";
import { useManage, useManageAction } from "./manage-context";
import { dateIN, rupees } from "./ui";
import { Dictation } from "@/components/ui/voice-button";

/** Rent that tenants say they paid by UPI: check the bank account, then answer. */
export function RentToConfirmCard({ d }: { d: Dashboard }) {
  const { rentToConfirm, isOwner } = useManage();
  if (rentToConfirm.length === 0) return null;
  return (
    <section className="admin-card mb-4 rounded-2xl border-coral/30">
      <CardHead title="Reported paid by UPI" icon={IndianRupee} right={<span className="text-xs text-muted-2">{rentToConfirm.length} to check</span>} />
      <p className="px-4 pt-3 text-xs text-muted-2">{isOwner ? "The money goes straight to your UPI ID. Check your bank or UPI app for the reference, then answer." : "The money goes straight to the owner’s UPI ID. Answer once the owner has seen the reference in their bank or UPI app."} EasyStay never holds the money.</p>
      <ul className="divide-y divide-ink/[0.07] text-sm">
        {rentToConfirm.map((r) => <Row key={r.id} r={r} d={d} />)}
      </ul>
    </section>
  );
}

/**
 * The second step of "Received", the same on the Rent page and in the dashboard's popup: the amount
 * and the month are said back, so a slip of the finger isn't recorded as rent paid.
 */
export function ReceivedStep({ r, onBack }: { r: RentMonth; onBack: () => void }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const what = `${rupees(r.amount)} for ${monthLabel(r.month)}`;
  return (
    <div className="admin-well flex w-full flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm">
      <span className="font-semibold">Mark {what} as received?</span>
      <span className="flex gap-2 max-sm:w-full">
        <Button size="sm" variant="ghost" className="max-sm:flex-1" disabled={busy} onClick={onBack}>Back</Button>
        <Button size="sm" className="max-sm:flex-1" loading={busy} autoFocus onClick={() => void run(() => repo.answerRent(r, true), `${what} marked received.`)}>Yes, received</Button>
      </span>
    </div>
  );
}

function Row({ r, d }: { r: RentMonth; d: Dashboard }) {
  const [refusing, setRefusing] = useState(false);
  /** "Received" was tapped: the second step is showing. */
  const [confirming, setConfirming] = useState(false);
  const t = d.tenancies.find((x) => x.id === r.tenancyId) ?? null;
  const u = t ? findUnit(d, t.unitId) : null;
  return (
    <li className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
      <span className="min-w-0">
        <span className="block font-bold">
          {t ? <Link href={`/manage/tenants/${t.id}`} className="text-ink hover:text-brand-dark">{t.name || "No name"}</Link> : "A tenant"}
          <span className="ml-2 font-semibold tabular-nums">{rupees(r.amount)}</span>
          <span className="ml-2 font-normal text-muted-2">for {monthLabel(r.month)}</span>
        </span>
        <span className="block text-xs text-muted-2">
          {[u ? `${u.building.name}, ${spaceTitle(u.unit, t!.bed)}` : null, r.sentAt ? `reported ${dateIN(r.sentAt)}` : null].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          {r.utr ? <span>UPI reference <strong className="font-mono tracking-wide tabular-nums">{r.utr}</strong></span> : <span className="text-muted-2">No reference number</span>}
          {r.proof && <a href={r.proof} target="_blank" rel="noreferrer" className="font-bold">See the screenshot</a>}
        </span>
      </span>
      {confirming ? (
        <ReceivedStep r={r} onBack={() => setConfirming(false)} />
      ) : (
        <span className="flex items-center gap-2 max-sm:w-full">
          <Button size="sm" variant="destructive" className="max-sm:flex-1" onClick={() => setRefusing(true)}>Not received</Button>
          <Button size="sm" className="max-sm:flex-1" onClick={() => setConfirming(true)}>Received</Button>
        </span>
      )}
      {refusing && <NotReceivedDialog r={r} who={t?.name || "the tenant"} onClose={() => setRefusing(false)} />}
    </li>
  );
}

/** "Not received", with room to say why: the tenant reads the reason in My Stay and can report the payment again. */
function NotReceivedDialog({ r, who, onClose }: { r: RentMonth; who: string; onClose: () => void }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const [note, setNote] = useState("");
  const [missing, setMissing] = useState(false);
  // As in the dashboard's popup: the tenant is always told why, so they know what to fix.
  const save = async () => {
    if (note.trim() === "") return setMissing(true);
    if (await run(() => repo.answerRent(r, false, note.trim()), "Marked not received. The tenant is told.")) onClose();
  };
  return (
    <AppDialog open onClose={onClose} title="Payment not received?" description={`${rupees(r.amount)} for ${monthLabel(r.month)} from ${who}. The tenant is told and can send it again.`}>
      <form
        className="mt-6 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Reason for the tenant" hint={missing && note.trim() === "" ? "Write a reason: the tenant sees it in My Stay." : `${note.length} of ${MAX_PAY_NOTE} characters. They see it in My Stay.`}>
          <Dictation value={note} onChange={setNote} maxLength={MAX_PAY_NOTE}>
            <textarea className={`${field} h-24 resize-y py-2`} maxLength={MAX_PAY_NOTE} required aria-invalid={missing && note.trim() === ""} autoFocus placeholder="e.g. No payment with this UTR in my account" value={note} onChange={(e) => setNote(e.target.value)} />
          </Dictation>
        </Field>
        <DialogActions onClose={onClose} busy={busy}>Mark not received</DialogActions>
      </form>
    </AppDialog>
  );
}

/**
 * One in-app reminder to everyone with rent pending (once a day each). The Worker reminds for any
 * unpaid month, so the button is there whenever a current tenant owes one: `pending` is only what
 * the list beside it counts (this month), and the label says so when the two differ.
 */
export function RemindAllButton({ pending }: { pending?: number }) {
  const { repo, data, now, rentToConfirm } = useManage();
  const { busy, run } = useManageAction();
  const toast = useToast();
  // As the Worker counts: a month the tenant reported paid and the owner hasn't answered isn't chased.
  const waiting = new Set(rentToConfirm.map((r) => `${r.tenancyId}_${r.month}`));
  const owing = data ? data.tenancies.filter((t) => isActive(t) && unpaidMonths(t, now).some((m) => !waiting.has(`${t.id}_${m}`))).length : (pending ?? 0);
  if (owing === 0) return null;
  const go = () =>
    run(async () => {
      const r = await repo.remind(null);
      const said = [
        r.sent > 0 ? `Reminded ${r.sent} ${r.sent === 1 ? "tenant" : "tenants"}` : "Nobody new to remind",
        r.already > 0 ? `${r.already} already reminded today` : null,
        r.notLinked > 0 ? `${r.notLinked} not on the app (remind them on WhatsApp)` : null,
      ].filter(Boolean);
      toast(`${said.join(". ")}.`);
    });
  const earlier = pending !== undefined && owing !== pending;
  return (
    <Button
      size="sm"
      variant="neutral"
      loading={busy}
      title={earlier ? `Remind all ${owing} who owe: everyone with unpaid rent, earlier months included.` : undefined}
      aria-label={earlier ? `Remind all ${owing} who owe, earlier months included` : undefined}
      onClick={() => void go()}
    >
      {/* Kept short so the card's title stays on one line on a phone. */}
      <BellRing aria-hidden /> {earlier ? `Remind all · ${owing}` : "Remind all"}
    </Button>
  );
}
