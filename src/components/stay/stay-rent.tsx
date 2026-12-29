"use client";

import { Check, Copy, History, ImagePlus, Smartphone, X, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorNote } from "@/components/ui/primitives";
import { useToast } from "@/hooks/use-toast";
import { formatRupees } from "@/lib/domain/format";
import { deducted, depositHeld } from "@/lib/manage/extras";
import { daysOverdue, dueFor, isPaid, monthLabel, rentDueDate, rentDueDay, tenancyMonths } from "@/lib/manage/models";
import { type MeterReading, meterCost, meterUnits } from "@/lib/manage/premium";
import { everUndone, historyLabel, rentChangeLine, rentChangesOf } from "@/lib/manage/rent-history";
import type { StayRepo } from "@/lib/stay/repo";
import { type MyStay, UTR_PATTERN, nextToPay, payRentUri, rentStateOf, reopenedByOwner, stayEnded, stayPending } from "@/lib/stay/stay";
import { Fact, InfoNote, Panel, RentStatePill, SectionTitle, dateLabel, ordinal } from "./parts";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** Rent: what to pay next (Pay rent by UPI, I've paid), every month with its state, and the deposit. */
export function StayRent({ stay, repo, now }: { stay: MyStay; repo: StayRepo; now: number }) {
  const t = stay.tenancy;
  const months = tenancyMonths(t, now);
  const toPay = stayEnded(stay) ? null : nextToPay(stay, now);
  const paidCount = months.filter((m) => rentStateOf(stay, m) === "paid").length;

  return (
    <div className="flex flex-col gap-4">
      {toPay && <PayBox stay={stay} repo={repo} month={toPay} now={now} />}

      <Panel tone="soft" className="flex flex-col gap-2">
        <Fact label="Rent" value={`${formatRupees(t.rent)} / month`} />
        <Fact label="Rent due on" value={`${ordinal(rentDueDay(t))} of every month`} />
        {t.reminderPause && t.reminderPause.until > now && <Fact label="Promised for" value={dateLabel(t.reminderPause.until)} />}
        <p className="text-xs font-semibold text-muted-foreground">
          {paidCount} of {months.length} {months.length === 1 ? "month" : "months"} paid
        </p>
      </Panel>

      {months.length > 0 ? (
        <>
          <SectionTitle>Payments</SectionTitle>
          <Panel className="divide-y divide-line py-1.5">
            {months.map((m) => (
              <PaymentMonth key={m} stay={stay} repo={repo} month={m} />
            ))}
          </Panel>
        </>
      ) : (
        <p className="text-[13px] font-medium text-muted-foreground">Rent starts after the joining date.</p>
      )}

      {t.deposit > 0 && <DepositBox stay={stay} />}
    </div>
  );
}

/** "Rent for December 2026 · ₹7,500": Pay rent (opens the UPI app) and I've paid (UTR or screenshot to the owner). */
function PayBox({ stay, repo, month, now }: { stay: MyStay; repo: StayRepo; month: string; now: number }) {
  // The month a dialog was opened for: a live update can move "next to pay" on while it is open.
  const [paying, setPaying] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  // "I've paid" kept on this device until the connection is back: said here once its form has closed.
  const [pending, setPending] = useState<string | null>(null);
  const reopened = reopenedByOwner(stay, month);
  const t = stay.tenancy;
  const amount = dueFor(t, month);
  const notReceived = rentStateOf(stay, month) === "notReceived";
  const late = daysOverdue(t, month, now);
  const note = t.payNotes[month];

  return (
    <Panel tone="blush" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[15px] font-bold">Rent for {monthLabel(month)}</span>
        <span className="text-lg font-extrabold text-brand">{formatRupees(amount)}</span>
      </div>
      {notReceived ? (
        <p className="text-xs leading-relaxed font-semibold text-brand-dark">
          Your owner couldn’t find this payment.{note ? ` Their note: “${note.text}”` : ""} Check the UTR or screenshot and send it again, or talk to your owner.
        </p>
      ) : (
        late > 0 && (
          <p className="text-xs font-semibold text-brand-dark">
            {late === 1 ? "Due since yesterday." : `Overdue by ${late} days.`} It was due on the {ordinal(rentDueDate(t, month).getDate())}.
          </p>
        )
      )}
      {reopened ? (
        <p className="text-xs leading-relaxed font-medium text-muted-2">
          Your owner confirmed your UPI payment for this month and then marked it unpaid again. It can’t be reported here a second time: settle it with your owner directly, and they mark it paid.
        </p>
      ) : stay.upiId ? (
        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="outline"
            onClick={() => {
              setPending(null);
              setReporting(month);
            }}
          >
            I’ve paid
          </Button>
          <Button onClick={() => setPaying(month)}>Pay rent</Button>
        </div>
      ) : (
        <p className="text-xs leading-relaxed font-medium text-muted-2">
          Your owner hasn’t added a UPI ID for this place, so pay them the usual way. They mark it paid here once they have it.
        </p>
      )}
      {stay.upiId && paying && (
        <PayDialog
          stay={stay}
          month={paying}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setReporting(paying);
            setPaying(null);
          }}
        />
      )}
      {pending && <InfoNote className="bg-white">{pending}</InfoNote>}
      {reporting && <PaidDialog stay={stay} repo={repo} month={reporting} onClose={() => setReporting(null)} onPending={setPending} />}
    </Panel>
  );
}

/**
 * Before leaving for the UPI app: what will happen, and that EasyStay never holds the money. On a
 * computer no UPI app opens, so the UPI ID is there to copy into the phone.
 */
function PayDialog({ stay, month, onClose, onPaid }: { stay: MyStay; month: string; onClose: () => void; onPaid: () => void }) {
  const toast = useToast();
  const [opened, setOpened] = useState(false);
  const upi = stay.upiId ?? "";
  const amount = formatRupees(dueFor(stay.tenancy, month));

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(upi);
      toast("UPI ID copied");
    } catch {
      toast("Couldn’t copy. Select the UPI ID and copy it yourself.", "error");
    }
  };

  return (
    <AppDialog open onClose={onClose} title="Pay rent by UPI">
      <div className="mt-3 flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-muted-2">
          You’ll be taken to your UPI app (Google Pay, PhonePe, Paytm…) with {amount} filled in. EasyStay doesn’t collect rent; the money goes straight to the owner.
        </p>
        <div className="flex items-center justify-between gap-3 rounded-[14px] bg-surface px-3.5 py-3">
          <span className="min-w-0 text-[13px] font-bold break-all select-all">UPI ID: {upi}</span>
          <button type="button" onClick={copy} className="inline-flex shrink-0 items-center gap-1 text-[13px] font-bold text-brand-dark hover:text-ink">
            <Copy aria-hidden className="size-3.5" /> Copy
          </button>
        </div>
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-muted-2">
          <li>Pay {amount} in your UPI app.</li>
          <li>Come back here and tap <strong className="font-bold text-ink">I’ve paid</strong>, with the UTR or a screenshot.</li>
          <li>Your owner checks it and marks the month paid. You get a confirmation.</li>
        </ol>
        <p className="flex items-start gap-2 text-xs leading-relaxed font-medium text-muted-foreground">
          <Smartphone aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          On a computer no UPI app opens: pay to the UPI ID above from your phone.
        </p>
        <div className="flex flex-col gap-2.5">
          <a href={payRentUri(stay, month)} onClick={() => setOpened(true)} className={buttonClass("primary", "md", "w-full")}>
            Open UPI app
          </a>
          <Button variant={opened ? "outline" : "neutral"} block onClick={onPaid}>
            I’ve paid, tell my owner
          </Button>
        </div>
      </div>
    </AppDialog>
  );
}

/** The 12-digit UTR from the UPI app and/or a screenshot, sent to the owner through EasyStay (a UTR works once). */
function PaidDialog({ stay, repo, month, onClose, onPending }: { stay: MyStay; repo: StayRepo; month: string; onClose: () => void; onPending: (message: string) => void }) {
  const toast = useToast();
  const [utr, setUtr] = useState("");
  const [shot, setShot] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shot) return;
    const url = URL.createObjectURL(shot);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the preview follows the chosen file
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [shot]);

  const code = utr.trim();
  const utrOk = code === "" || UTR_PATTERN.test(code);
  const ready = (code !== "" || shot !== null) && utrOk;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!ready) {
      setError("Enter the 12-digit UTR from your UPI app, or attach a screenshot of the payment.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { uploadStayFile } = await import("@/lib/stay/client");
      const proof = shot ? await uploadStayFile("payments", shot) : null;
      await repo.reportPaid(stay.tenancy.id, month, { utr: code || null, proof });
      toast("Sent. Your owner will confirm the payment.");
      onClose();
    } catch (err) {
      // Still queued on this device: it is sent as far as the tenant goes, and a UTR works once.
      if (stayPending(err)) {
        onPending(err.message);
        onClose();
      } else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppDialog open onClose={onClose} title="Tell your owner you paid" description={`Rent for ${monthLabel(month)} · ${formatRupees(dueFor(stay.tenancy, month))}`}>
      <form onSubmit={send} className="mt-4 flex flex-col gap-4" noValidate>
        <p className="text-[13px] leading-relaxed text-muted-2">
          Type the 12-digit UTR (UPI reference number) from your UPI app’s payment details, attach a screenshot of the payment, or both. Your owner checks it before confirming.
        </p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="stay-utr">UTR / UPI reference</Label>
          <Input
            id="stay-utr"
            inputMode="numeric"
            autoComplete="off"
            placeholder="12 digits"
            maxLength={12}
            value={utr}
            aria-invalid={!utrOk}
            aria-describedby={utrOk ? undefined : "stay-utr-hint"}
            onChange={(e) => setUtr(e.target.value.replace(/\D/g, "").slice(0, 12))}
          />
          {!utrOk && (
            <span id="stay-utr-hint" role="status" className="text-xs font-semibold text-brand-dark">
              A UTR has 12 digits. You typed {code.length}.
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold">Payment screenshot</span>
          <input
            ref={file}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label="Payment screenshot"
            onChange={(e) => {
              setShot(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
          {shot && preview ? (
            <div className="flex items-center gap-3 rounded-[14px] border border-line p-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
              <img src={preview} alt="The screenshot you attached" className="size-16 rounded-lg object-cover" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">Screenshot attached</span>
              <button type="button" onClick={() => file.current?.click()} className="text-[13px] font-bold text-brand hover:text-brand-dark">
                Change
              </button>
              <button
                type="button"
                aria-label="Remove screenshot"
                onClick={() => {
                  setShot(null);
                  setPreview(null);
                }}
                className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-surface hover:text-ink"
              >
                <X aria-hidden className="size-4" />
              </button>
            </div>
          ) : (
            <Button variant="neutral" onClick={() => file.current?.click()}>
              <ImagePlus aria-hidden /> Attach payment screenshot
            </Button>
          )}
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex flex-col gap-2.5 sm:flex-row-reverse">
          <Button type="submit" className="sm:flex-1" loading={busy}>
            Send to owner
          </Button>
          <Button type="button" variant="neutral" className="sm:flex-1" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

/** One month in Payments: its state, rent, electricity (with the reading) and total, and the rent history. */
function PaymentMonth({ stay, repo, month }: { stay: MyStay; repo: StayRepo; month: string }) {
  const [history, setHistory] = useState(false);
  const [reading, setReading] = useState(false);
  const t = stay.tenancy;
  const share = t.electricity[month] ?? 0;
  const due = dueFor(t, month);
  const state = rentStateOf(stay, month);
  // What was paid (or reported) may differ, e.g. paid before the electricity share was added.
  const paid = t.payments[month] ?? stay.rentMonths[month]?.amount;
  const changes = rentChangesOf(t, month);
  const note = state === "notReceived" ? t.payNotes[month] : undefined;
  const paidOn = t.paidOn[month];

  const line = (label: string, value: string, strong = false) => (
    <div className="flex items-baseline justify-between gap-3">
      <span className={strong ? "text-[13px] font-bold" : "text-[13px] font-medium text-muted-foreground"}>{label}</span>
      <span className={strong ? "text-[15px] font-extrabold" : "text-[13px] font-semibold"}>{value}</span>
    </div>
  );

  return (
    <div className="flex flex-col gap-1.5 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[15px] font-extrabold">{monthLabel(month)}</span>
        <RentStatePill state={state} />
      </div>
      {share > 0 && (
        <>
          {line("Rent", formatRupees(due - share))}
          {line("Electricity", formatRupees(share))}
        </>
      )}
      {line(share > 0 ? "Total" : "Rent", formatRupees(due), true)}
      {paid !== undefined && paid !== due && line(isPaid(t, month) ? "Paid" : "You reported", formatRupees(paid))}
      {state === "paid" && paidOn !== undefined && <span className="text-xs font-medium text-muted-foreground">Marked paid on {dateLabel(paidOn)}</span>}
      {state === "sent" && <span className="text-xs font-medium text-muted-foreground">Sent to your owner on {dateLabel(stay.rentMonths[month]?.sentAt ?? 0)}. You’re told when they confirm it.</span>}
      {note && <span className="text-xs font-semibold text-brand-dark">Owner’s note: “{note.text}”</span>}
      {(share > 0 || changes.length > 0) && (
        <div className="mt-1 flex flex-wrap gap-2">
          {share > 0 && (
            <button type="button" onClick={() => setReading(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-bold text-ink hover:border-input">
              <Zap aria-hidden className="size-3.5" /> View meter reading
            </button>
          )}
          {changes.length > 0 && (
            <button
              type="button"
              onClick={() => setHistory(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold hover:border-input ${everUndone(changes) ? "border-blush-line text-brand-dark" : "border-line text-ink"}`}
            >
              <History aria-hidden className="size-3.5" /> {historyLabel(changes.length)}
            </button>
          )}
        </div>
      )}
      {history && (
        <AppDialog open onClose={() => setHistory(false)} title={`Rent history · ${monthLabel(month)}`} description="Every Mark paid and Undo, newest first. These can’t be edited or removed.">
          <ul className="mt-4 flex flex-col gap-2.5">
            {[...changes].reverse().map((c) => (
              <li key={`${c.at}-${c.paid}`} className={`flex items-start gap-2.5 text-[13px] leading-relaxed font-semibold ${c.paid ? "text-ink" : "text-brand-dark"}`}>
                {c.paid ? <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" /> : <X aria-hidden className="mt-0.5 size-4 shrink-0" />}
                <span>
                  {rentChangeLine(c, t.ownerId, stay.caretakers)}
                  {c.paid && c.amount !== null ? ` · ${formatRupees(c.amount)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </AppDialog>
      )}
      {reading && <ReadingDialog stay={stay} repo={repo} month={month} onClose={() => setReading(false)} />}
    </div>
  );
}

/** The reading behind the tenant's electricity share: both meter values, units × price, the bill, the split and the photo. */
function ReadingDialog({ stay, repo, month, onClose }: { stay: MyStay; repo: StayRepo; month: string; onClose: () => void }) {
  const [r, setR] = useState<MeterReading | null | undefined>(undefined);
  const t = stay.tenancy;
  useEffect(() => {
    let live = true;
    void repo.meterReading(t.unitId, month).then((x) => live && setR(x));
    return () => {
      live = false;
    };
  }, [repo, t.unitId, month]);

  const people = r ? Object.keys(r.shares).length : 0;
  return (
    <AppDialog open onClose={onClose} title={`Electricity · ${monthLabel(month)}`}>
      <div className="mt-4 flex flex-col gap-2.5">
        {r === undefined ? (
          <div className="h-28 animate-pulse rounded-xl bg-surface" role="status" aria-label="Loading the reading" />
        ) : r === null ? (
          <p className="text-sm leading-relaxed text-muted-2">
            The reading for this month isn’t available to you any more. Your share stays as it was added: {formatRupees(t.electricity[month] ?? 0)}.
          </p>
        ) : (
          <>
            <Fact label="Last month’s reading" value={String(r.previous)} />
            <Fact label="This month’s reading" value={String(r.reading)} />
            <Fact label="Units used" value={`${meterUnits(r)} × ₹${(r.rate / 100).toFixed(2)}`} />
            <Fact label="Room’s bill" value={formatRupees(meterCost(r))} />
            <Fact label="Split between" value={people === 1 ? "1 person" : `${people} people`} />
            <Fact label="Your share" value={formatRupees(r.shares[t.id] ?? t.electricity[month] ?? 0)} />
            <p className="text-xs font-medium text-muted-foreground">
              Entered by {r.by === t.ownerId ? "the owner" : stay.caretakers[r.by] ? `${stay.caretakers[r.by]} (caretaker)` : "a caretaker"} on {dateLabel(r.at)}
            </p>
            {r.photo && (
              <a href={r.photo} target="_blank" rel="noreferrer" className="mt-1 block overflow-hidden rounded-[14px] border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element -- a remote photo from the owner's upload folder */}
                <img src={r.photo} alt="Photo of the meter" loading="lazy" decoding="async" className="max-h-64 w-full object-cover" />
              </a>
            )}
          </>
        )}
      </div>
    </AppDialog>
  );
}

/** The deposit, what was deducted (with the reason) and what came back: the same record the owner keeps. */
function DepositBox({ stay }: { stay: MyStay }) {
  const t = stay.tenancy;
  const r = t.depositRecord;
  const empty = r.receivedAt === null && r.deductions.length === 0 && r.returned === null;
  return (
    <>
      <SectionTitle>Deposit</SectionTitle>
      <Panel className="flex flex-col gap-2">
        <Fact label="Deposit" value={formatRupees(t.deposit)} />
        {!empty && (
          <>
            {r.receivedAt !== null && <Fact label="Received by owner" value={dateLabel(r.receivedAt)} />}
            {r.deductions.map((d) => (
              <Fact key={`${d.at}-${d.reason}`} label={`Deducted · ${d.reason}`} value={`− ${formatRupees(d.amount)}`} />
            ))}
            {r.returned !== null && <Fact label={r.returnedAt ? `Returned on ${dateLabel(r.returnedAt)}` : "Returned"} value={formatRupees(r.returned)} />}
            {(deducted(r) > 0 || r.returned !== null) && <Fact label="Still with owner" value={formatRupees(depositHeld(t))} />}
          </>
        )}
      </Panel>
    </>
  );
}
