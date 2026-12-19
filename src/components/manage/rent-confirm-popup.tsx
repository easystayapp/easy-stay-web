"use client";

/* eslint-disable @next/next/no-img-element -- payment screenshots live on the Worker's storage host */
import Link from "next/link";
import { useState } from "react";
import { Field, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { Dictation } from "@/components/ui/voice-button";
import type { RentMonth } from "@/lib/manage/extras";
import { MAX_PAY_NOTE, monthLabel, spaceTitle } from "@/lib/manage/models";
import { type Dashboard, findUnit } from "@/lib/manage/views";
import { useManage, useManageAction } from "./manage-context";
import { Problem, dateIN, rupees } from "./ui";

/** The reports already shown this session (sessionStorage), so "Later" holds until a new one comes in. */
const SEEN_KEY = "manage.rentReportsSeen";
function readSeen(): Set<string> {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
function writeSeen(seen: Set<string>) {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
  } catch {
    // Private mode or storage full: the popup may show again on the next visit, no harm.
  }
}

/**
 * Rent tenants reported paying by UPI, put in front of the owner (or caretaker) when the dashboard
 * opens: each one is answered here, Received (after a second look at the amount) or Reject with a
 * reason the tenant reads in My Stay. "Later" puts the popup away for this session, until another
 * report comes in. The same answers stay on the Rent page.
 */
export function RentConfirmPopup({ d }: { d: Dashboard }) {
  const { rentToConfirm, isOwner } = useManage();
  const [seen, setSeen] = useState(readSeen);
  // Once they start answering, the popup stays until "Later" or nothing is left, even after the new reports are done.
  const [answering, setAnswering] = useState(false);
  const open = rentToConfirm.length > 0 && (answering || rentToConfirm.some((r) => !seen.has(r.id)));
  const later = () => {
    const next = new Set([...seen, ...rentToConfirm.map((r) => r.id)]);
    writeSeen(next);
    setSeen(next);
    setAnswering(false);
  };
  if (!open) return null;
  const n = rentToConfirm.length;
  return (
    <AppDialog
      open
      onClose={later}
      wide
      title={n === 1 ? "A tenant says they paid rent" : `${n} tenants say they paid rent`}
      description={`${isOwner ? "The money goes straight to your UPI ID. Check your bank or UPI app for the reference, then answer." : "The money goes straight to the owner’s UPI ID. Answer once the owner has seen the reference in their bank or UPI app."} The tenant is told your answer.`}
    >
      <ul className="mt-4 divide-y divide-ink/[0.07] rounded-2xl border border-ink/[0.07]">
        {rentToConfirm.map((r) => <Report key={r.id} r={r} d={d} onLeave={later} onAnswer={() => setAnswering(true)} />)}
      </ul>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-ink/[0.07] pt-4">
        <ButtonLink href="/manage/rent" size="sm" variant="ghost" className="max-sm:flex-1" onClick={later}>Open Rent</ButtonLink>
        <Button size="sm" variant="neutral" className="max-sm:flex-1" onClick={later}>Later</Button>
      </div>
    </AppDialog>
  );
}

/** One report: who, where, which month, how much and the proof; then Received or Reject. */
function Report({ r, d, onLeave, onAnswer }: { r: RentMonth; d: Dashboard; onLeave: () => void; onAnswer: () => void }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const [step, setStep] = useState<"ask" | "received" | "reject">("ask");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const go = (next: typeof step) => {
    onAnswer();
    setStep(next);
  };
  const t = d.tenancies.find((x) => x.id === r.tenancyId) ?? null;
  const u = t ? findUnit(d, t.unitId) : null;
  const what = `${rupees(r.amount)} for ${monthLabel(r.month)}`;

  const reject = () => {
    setTried(true);
    if (note.trim() === "") return;
    void run(() => repo.answerRent(r, false, note), "Marked not received. The tenant is told why.");
  };

  return (
    <li className="space-y-3 px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block font-bold">
            {t ? <Link href={`/manage/tenants/${t.id}`} className="text-ink hover:text-brand-dark" onClick={onLeave}>{t.name || "No name"}</Link> : "A tenant"}
          </span>
          <span className="block text-xs text-muted-2">{[u && t ? `${u.building.name}, ${spaceTitle(u.unit, t.bed)}` : null, r.sentAt ? `reported ${dateIN(r.sentAt)}` : null].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="text-right whitespace-nowrap">
          <span className="block font-bold tabular-nums">{rupees(r.amount)}</span>
          <span className="block text-xs text-muted-2">{monthLabel(r.month)}</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs">
        {r.proof && (
          <a href={r.proof} target="_blank" rel="noreferrer" className="block size-14 shrink-0 overflow-hidden rounded-lg border border-ink/10 bg-ink/[0.04]" title="See the screenshot">
            <img src={r.proof} alt={`Payment screenshot for ${monthLabel(r.month)}`} loading="lazy" className="size-full object-cover" />
          </a>
        )}
        <span className="min-w-0 space-y-0.5">
          {r.utr ? <span className="block">UPI reference <strong className="font-mono tracking-wide tabular-nums">{r.utr}</strong></span> : <span className="block text-muted-2">No reference number</span>}
          {r.proof && <a href={r.proof} target="_blank" rel="noreferrer" className="block font-bold">See the screenshot</a>}
        </span>
      </div>

      {step === "ask" && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="destructive" className="max-sm:flex-1" disabled={busy} onClick={() => go("reject")}>Reject</Button>
          <Button size="sm" className="max-sm:flex-1" disabled={busy} onClick={() => go("received")}>Received</Button>
        </div>
      )}

      {step === "received" && (
        <div className="admin-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2">
          <span className="font-semibold">Mark {what} as received?</span>
          <span className="flex gap-2 max-sm:w-full">
            <Button size="sm" variant="ghost" className="max-sm:flex-1" disabled={busy} onClick={() => setStep("ask")}>Back</Button>
            <Button size="sm" className="max-sm:flex-1" loading={busy} onClick={() => void run(() => repo.answerRent(r, true), `${what} marked received.`)}>Yes, received</Button>
          </span>
        </div>
      )}

      {step === "reject" && (
        <form
          className="admin-well grid gap-3 rounded-xl p-3"
          onSubmit={(e) => {
            e.preventDefault();
            reject();
          }}
        >
          <Field label="Reason for the tenant" hint={`${note.length} of ${MAX_PAY_NOTE} characters. They see it in My Stay and can report the payment again.`}>
            <Dictation value={note} onChange={setNote} maxLength={MAX_PAY_NOTE}>
              <textarea
                className={`${field} h-20 resize-y bg-white py-2`}
                maxLength={MAX_PAY_NOTE}
                autoFocus
                placeholder="e.g. No payment with this UTR in my account"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-invalid={(tried && note.trim() === "") || undefined}
              />
            </Dictation>
            <Problem>{tried && note.trim() === "" ? "Tell the tenant why, so they can check and send it again." : undefined}</Problem>
          </Field>
          <span className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" className="max-sm:flex-1" disabled={busy} onClick={() => setStep("ask")}>Back</Button>
            <Button type="submit" size="sm" variant="destructive" className="max-sm:flex-1" loading={busy}>Reject payment</Button>
          </span>
        </form>
      )}
    </li>
  );
}
