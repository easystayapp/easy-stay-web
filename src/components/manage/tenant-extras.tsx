"use client";

/* eslint-disable @next/next/no-img-element -- stay photos live on the Worker's storage host */
import { BellRing, Camera, ChevronDown, Copy, KeyRound, PiggyBank, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CardHead, Field, Pill, field } from "@/components/admin/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, buttonClass } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useToast } from "@/hooks/use-toast";
import { MAX_DEDUCTION_REASON, MAX_PAUSE_DAYS, deducted, depositHeld, inviteIsOpen, pauseDay } from "@/lib/manage/extras";
import { DAY_MS, type DepositRecord, INVITE_HOURS, type Invite, type StayPhoto, type Tenancy, dueFor, isActive, isLinked, lastTenDigits, monthKey, monthLabel, spaceTitle, unpaidMonths } from "@/lib/manage/models";
import { toDisplay } from "@/lib/manage/time-text";
import { findUnit } from "@/lib/manage/views";
import { uploadWorkerFile, useManage, useManageAction } from "./manage-context";
import { RupeeField, dateIN, fromDateInput, rupees, toDateInput } from "./ui";
import { DatePicker } from "@/components/ui/date-picker";
import { WhatsAppIcon } from "@/components/ui/whatsapp-icon";

const MAX_STAY_PHOTOS = 10;

/** Where the app is installed from (the app's AppConfig.shareUrl). */
const APP_URL = "https://play.google.com/store/apps/details?id=com.easystay.easystay";

const pad2 = (n: number) => String(n).padStart(2, "0");
/** "20 Dec 2026, 3:45 PM": when an invite code stops working (it lasts a day, so the hour matters). */
export const inviteUntil = (ms: number) => {
  const d = new Date(ms);
  return `${dateIN(ms)}, ${toDisplay(`${pad2(d.getHours())}:${pad2(d.getMinutes())}`)}`;
};

/** "PG name, Room 101, bed A": the stay a code links to, as the invite message names it. */
function usePlace(t: Tenancy): string {
  const { data } = useManage();
  const u = data ? findUnit(data, t.unitId) : null;
  return u ? `${u.building.name}, ${spaceTitle(u.unit, t.bed)}` : "";
}

/** The time now, looked at again once `at` passes (and when the tab wakes up, as its timers run late). */
function useClockAt(at: number | null): number {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (at === null) return;
    const look = () => setClock(Date.now());
    // setTimeout holds about 24 days at most; a code lasts 24 hours.
    const timer = setTimeout(look, Math.min(Math.max(0, at - Date.now()) + 500, 2 ** 31 - 1));
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [at]);
  return clock;
}

/**
 * The tenant's invite code: `open` while one works, otherwise `expired`, the newest that ran out
 * unused (offered again as "New code"). `make` hands back the open code or makes a new one, and
 * clears the expired one away.
 */
function useInvite(t: Tenancy) {
  const { repo, invites, now: joined } = useManage();
  const { busy, run } = useManageAction();
  const unused = invites.filter((i) => i.tenancyId === t.id && i.usedBy === null).sort((a, b) => b.createdAt - a.createdAt);
  // The dashboard's `now` moves only when data changes; a code runs out by the clock, so look again then.
  const now = Math.max(joined, useClockAt(unused.find((i) => inviteIsOpen(i, joined))?.expiresAt ?? null));
  const open = unused.find((i) => inviteIsOpen(i, now)) ?? null;
  const expired = open ? null : (unused[0] ?? null);
  const make = () =>
    run(async () => {
      await repo.inviteTenant(t, open ?? undefined);
      if (expired) await repo.deleteInvite(expired.code).catch(() => {});
    }, open ? undefined : `Invite code ready. It works once, for ${INVITE_HOURS} hours.`);
  const withdraw = () => (open ? run(() => repo.deleteInvite(open.code), "Code withdrawn.") : Promise.resolve(false));
  return { open, expired, busy, make, withdraw };
}

/** The message to send with a code, like the app's `S.inviteMessage`. */
const inviteMessage = (t: Tenancy, place: string, invite: Invite) => {
  const first = t.name.trim().split(" ")[0];
  return `${first ? `Hi ${first}` : "Hi"}, your stay${place ? ` at ${place}` : ""} is on EasyStay. Install the app (${APP_URL}), open My Stay and enter this code to see your room, rent and payments: ${invite.code}\n\nThe code works once, until ${inviteUntil(invite.expiresAt)}.`;
};

/** The code, how long it works and the ways to pass it on; or the button that makes one. */
export function InviteBody({ t }: { t: Tenancy }) {
  const { open, expired, busy, make, withdraw } = useInvite(t);
  const place = usePlace(t);
  const toast = useToast();
  const digits = lastTenDigits(t.phone);
  const copy = async (code: string) => {
    await navigator.clipboard.writeText(code).catch(() => {});
    toast("Code copied.");
  };

  if (isLinked(t)) return <p className="text-sm text-muted-2">{t.name} sees this stay in the app: rent due, Pay rent by UPI, the notice board, complaints and the food menu.</p>;
  if (open) {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-muted-2">Give {t.name || "the tenant"} this code. They enter it under My Stay in the EasyStay app.</p>
        <p className="flex flex-wrap items-center gap-3">
          <span className="rounded-xl bg-ink/[0.05] px-4 py-2 font-mono text-2xl font-bold tracking-[0.3em] tabular-nums">{open.code}</span>
          <span className="text-xs text-muted-2">Works once, for {INVITE_HOURS} hours: until {inviteUntil(open.expiresAt)}</span>
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="neutral" onClick={() => void copy(open.code)}><Copy aria-hidden /> Copy code</Button>
          {digits.length === 10 && (
            <a className={buttonClass("whatsapp", "sm")} target="_blank" rel="noreferrer" href={`https://wa.me/91${digits}?text=${encodeURIComponent(inviteMessage(t, place, open))}`}>
              <WhatsAppIcon /> Send on WhatsApp
            </a>
          )}
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void withdraw()}>Withdraw code</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3 text-sm">
      {expired ? (
        <p className="text-muted-2">The code <strong className="font-mono tabular-nums">{expired.code}</strong> ran out on {inviteUntil(expired.expiresAt)} without being used. Make a new one: it works once, for {INVITE_HOURS} hours.</p>
      ) : (
        <p className="text-muted-2">With the app, {t.name || "the tenant"} sees the rent due, pays by UPI, raises complaints and reads your notices. An invite code links their account to this stay. It works once, for {INVITE_HOURS} hours.</p>
      )}
      <Button size="sm" loading={busy} onClick={() => void make()}><KeyRound aria-hidden /> {expired ? "Make a new code" : "Make an invite code"}</Button>
    </div>
  );
}

/** Whether the tenant uses the EasyStay app, and the 6-digit code that links them to this stay. */
export function AppLinkCard({ t }: { t: Tenancy }) {
  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="EasyStay app" icon={KeyRound} right={isLinked(t) ? <Pill tone="blue">On the app</Pill> : <Pill>Not on the app</Pill>} />
      <div className="p-4"><InviteBody t={t} /></div>
    </section>
  );
}

/** The code in a dialog, to pass on from a list or right after the tenant is added. */
export function InviteCodeDialog({ t, onClose }: { t: Tenancy; onClose: () => void }) {
  return (
    <AppDialog open onClose={onClose} title={`Invite ${t.name.trim().split(" ")[0] || "the tenant"} to the EasyStay app`}>
      <div className="mt-4"><InviteBody t={t} /></div>
      <div className="mt-5 flex justify-end border-t border-ink/[0.07] pt-4">
        <Button size="sm" variant="neutral" className="max-sm:flex-1" onClick={onClose}>Done</Button>
      </div>
    </AppDialog>
  );
}

/**
 * One line for a tenant row (the tenants list, a room's beds), as the app's room screen has it:
 * "Code 123456 · valid till …" with Share, "Code expired" with New code, or Invite to the app.
 * Nothing once they are on the app (the row's "On the app" pill says so) or after they moved out.
 */
export function InviteLink({ t }: { t: Tenancy }) {
  const { open, expired, busy, make } = useInvite(t);
  const [showing, setShowing] = useState(false);
  if (isLinked(t) || !isActive(t)) return null;
  const start = async () => {
    if (await make()) setShowing(true);
  };
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <KeyRound className="size-3.5 shrink-0 text-brand" aria-hidden />
      {open ? (
        <>
          <span className="font-semibold text-muted-2">Code <span className="font-mono text-ink tabular-nums">{open.code}</span> · valid till {inviteUntil(open.expiresAt)}</span>
          <Button size="xs" variant="text" onClick={() => setShowing(true)}>Share</Button>
        </>
      ) : expired ? (
        <>
          <span className="font-semibold text-muted-2">Code <span className="font-mono tabular-nums line-through">{expired.code}</span> expired</span>
          <Button size="xs" variant="text" loading={busy} onClick={() => void start()}>New code</Button>
        </>
      ) : (
        <Button size="xs" variant="text" loading={busy} onClick={() => void start()}>Invite to the EasyStay app</Button>
      )}
      {showing && <InviteCodeDialog t={t} onClose={() => setShowing(false)} />}
    </span>
  );
}

/**
 * A ready-made WhatsApp reminder for a tenant who isn't on EasyStay: their first name and what
 * they owe. One unpaid month reads like the app's `S.rentReminder` (that month's rent plus its
 * electricity); several name the run of months and the total, so nothing owed is left out.
 * `unpaid` is newest first, as `unpaidMonths` gives it. Null without a 10-digit number.
 */
export function whatsAppReminder(t: Pick<Tenancy, "name" | "phone" | "rent" | "electricity">, unpaid: string[], now: number): string | null {
  const digits = lastTenDigits(t.phone);
  if (digits.length !== 10) return null;
  const months = unpaid.length > 0 ? unpaid : [monthKey(now)];
  const oldest = months.at(-1)!;
  const total = months.reduce((sum, m) => sum + dueFor(t, m), 0);
  const first = t.name.trim().split(" ")[0];
  const owed =
    months.length === 1
      ? `your rent of ${rupees(total)} for ${monthLabel(oldest)} is due`
      : `your rent for ${months.length} months, ${monthLabel(oldest)} to ${monthLabel(months[0])}, is due: ${rupees(total)} in all`;
  const message = `${first ? `Hi ${first}` : "Hi"}, a gentle reminder that ${owed}. Thank you.`;
  return `https://wa.me/91${digits}?text=${encodeURIComponent(message)}`;
}

/** A rent reminder now, or none until the day the tenant promised to pay. */
export function RemindersCard({ t }: { t: Tenancy }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const [day, setDay] = useState(() => toDateInput(now + 5 * DAY_MS));
  const [reason, setReason] = useState("");
  const pause = t.reminderPause && t.reminderPause.until + DAY_MS > now ? t.reminderPause : null;
  const until = fromDateInput(day);
  const valid = until !== null && pauseDay(until, now) !== null;
  const unpaid = unpaidMonths(t, now);
  const owes = unpaid.length > 0;
  const onApp = isLinked(t);
  const whatsApp = onApp ? null : whatsAppReminder(t, unpaid, now);

  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="Rent reminders" icon={BellRing} right={pause ? <Pill tone="amber">Paused</Pill> : undefined} />
      <div className="space-y-3 p-4 text-sm">
        <p className="text-muted-2">
          {onApp ? "EasyStay reminds tenants on the app around their due day. You can also remind them now, once a day." : "This tenant isn’t on the app, so EasyStay can’t remind them there. Send the ready-made message on WhatsApp, or give them an invite code."}
        </p>
        {onApp ? (
          <Button size="sm" variant="soft" loading={busy} disabled={!owes} title={!owes ? "Nothing is due." : undefined} onClick={() => void run(() => repo.remind(t.id), `Reminder sent to ${t.name}.`)}>
            <BellRing aria-hidden /> Remind now
          </Button>
        ) : owes && whatsApp ? (
          <a className={buttonClass("soft", "sm")} target="_blank" rel="noreferrer" href={whatsApp}>
            <WhatsAppIcon /> Remind on WhatsApp
          </a>
        ) : (
          <Button size="sm" variant="soft" disabled title={!owes ? "Nothing is due." : "Add their 10-digit mobile number first."}>
            <WhatsAppIcon /> Remind on WhatsApp
          </Button>
        )}
        {pause ? (
          <p className="admin-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2">
            <span>No reminders until <strong>{dateIN(pause.until)}</strong>{pause.reason ? `: ${pause.reason}` : "."}</span>
            <Button size="xs" variant="ghost" loading={busy} onClick={() => void run(() => repo.resumeReminders(t), "Reminders are on again.")}>Resume</Button>
          </p>
        ) : (
          <details className="group border-t border-ink/[0.07] pt-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-ink select-none [&::-webkit-details-marker]:hidden">
              Pause reminders for a while
              <ChevronDown className="size-4 text-muted-2 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <form
              className="mt-3 grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (until && valid) void run(() => repo.pauseReminders(t, reason, until), `No reminders until ${dateIN(until.getTime())}.`);
              }}
            >
              <Field label="Pause until">
                <DatePicker className={field} value={day} min={toDateInput(now + DAY_MS)} max={toDateInput(now + (MAX_PAUSE_DAYS + 1) * DAY_MS)} onChange={setDay} />
              </Field>
              <Field label="Why" hint={onApp ? "Optional. The tenant promised a day, for example." : "Optional. EasyStay reminds you on that day."}>
                <input className={field} maxLength={80} placeholder="Salary comes on the 20th" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <span className="flex justify-end"><Button type="submit" size="sm" variant="neutral" loading={busy} disabled={!valid}>Pause reminders</Button></span>
            </form>
          </details>
        )}
      </div>
    </section>
  );
}

/** The deposit: when it came in, what was taken out of it and why, and what went back. */
export function DepositCard({ t }: { t: Tenancy }) {
  const { repo, now } = useManage();
  const { busy, run } = useManageAction();
  const r = t.depositRecord;
  const held = depositHeld(t);
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  // undefined: untouched, so the box offers everything still held. null: emptied, and it stays empty.
  const [back, setBack] = useState<number | null | undefined>(undefined);
  const save = (record: DepositRecord, done: string) => run(() => repo.setDeposit(t, record), done);
  const room = t.deposit - deducted(r) - (r.returned ?? 0);
  const canDeduct = amount !== null && amount > 0 && amount <= room && reason.trim() !== "";
  const returning = back === undefined ? held : back;

  if (t.deposit <= 0) {
    return (
      <section className="admin-card rounded-2xl">
        <CardHead title="Deposit" icon={PiggyBank} />
        <p className="p-4 text-sm text-muted-2">No deposit was recorded for this tenant. Add it with Edit to keep track of it here.</p>
      </section>
    );
  }

  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="Deposit" icon={PiggyBank} right={<span className="text-sm font-bold tabular-nums">{rupees(t.deposit)}</span>} />
      <div className="divide-y divide-ink/[0.07] text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <span>{r.receivedAt ? <>Received on <strong>{dateIN(r.receivedAt)}</strong></> : <span className="text-muted-2">Not marked as received</span>}</span>
          {r.receivedAt ? (
            <Button size="xs" variant="ghost" loading={busy} onClick={() => void save({ ...r, receivedAt: null }, "Deposit is not marked received.")}>Undo</Button>
          ) : (
            <Button size="xs" variant="soft" loading={busy} onClick={() => void save({ ...r, receivedAt: now }, "Deposit marked received.")}>Mark received today</Button>
          )}
        </div>

        <div className="space-y-2 px-4 py-3">
          <p className="text-xs font-bold">Deductions</p>
          {r.deductions.length === 0 ? (
            <p className="text-muted-2">None.</p>
          ) : (
            <ul className="space-y-1">
              {r.deductions.map((d, i) => (
                <li key={`${d.at}-${i}`} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="font-semibold tabular-nums">{rupees(d.amount)}</span> <span className="text-muted-2">{d.reason} · {dateIN(d.at)}</span>
                  </span>
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove the deduction of ${rupees(d.amount)}`} disabled={busy} onClick={() => void save({ ...r, deductions: r.deductions.filter((_, j) => j !== i) }, "Deduction removed.")}><Trash2 aria-hidden /></Button>
                </li>
              ))}
            </ul>
          )}
          {r.returned === null && room > 0 && (
            <form
              className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!canDeduct || amount === null) return;
                void save({ ...r, deductions: [...r.deductions, { amount, reason: reason.trim(), at: now }] }, "Deduction added.").then((ok) => {
                  if (ok) {
                    setAmount(null);
                    setReason("");
                  }
                });
              }}
            >
              <RupeeField value={amount} onChange={setAmount} placeholder="Amount" />
              <input className={field} aria-label="Reason for the deduction" placeholder="Reason" maxLength={MAX_DEDUCTION_REASON} value={reason} onChange={(e) => setReason(e.target.value)} />
              <span className="col-span-2 flex justify-end"><Button type="submit" size="sm" variant="neutral" loading={busy} disabled={!canDeduct}>Add deduction</Button></span>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          {r.returned !== null ? (
            <>
              <span>Returned <strong className="tabular-nums">{rupees(r.returned)}</strong>{r.returnedAt ? ` on ${dateIN(r.returnedAt)}` : ""}</span>
              <Button size="xs" variant="ghost" loading={busy} onClick={() => void save({ ...r, returned: null, returnedAt: null }, "Return undone.")}>Undo</Button>
            </>
          ) : (
            <>
              <span className="flex flex-wrap items-center gap-2">
                <span>Still with you: <strong className="tabular-nums">{rupees(held)}</strong></span>
                {!isActive(t) && <Pill tone="amber">To settle</Pill>}
              </span>
              <span className="flex items-center gap-2">
                <span className="w-28 pointer-coarse:w-32"><RupeeField value={returning} onChange={setBack} placeholder="Amount" invalid={returning !== null && returning > held} /></span>
                <Button
                  size="sm"
                  variant={isActive(t) ? "ghost" : "soft"}
                  loading={busy}
                  disabled={returning === null || returning > held}
                  title={returning === null ? "Enter the amount returned (0 if nothing went back)." : returning > held ? `At most ${rupees(held)} is still with you.` : undefined}
                  onClick={() => {
                    if (returning === null) return;
                    void save({ ...r, returned: returning, returnedAt: now }, `${rupees(returning)} recorded as returned.`).then((ok) => ok && setBack(undefined));
                  }}
                >
                  Record return
                </Button>
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** Photos of the room when the tenant moved in and when they left, from both sides, dated by EasyStay. */
export function StayPhotosCard({ t }: { t: Tenancy }) {
  return (
    <section className="admin-card rounded-2xl">
      <CardHead title="Move-in and move-out photos" icon={Camera} right={<span className="text-xs text-muted-2">Dated by EasyStay</span>} />
      <div className="grid gap-4 p-4 md:grid-cols-2">
        <Stage t={t} stage="IN" title="Moving in" photos={t.moveInPhotos} />
        <Stage t={t} stage="OUT" title="Moving out" photos={t.moveOutPhotos} />
      </div>
      <p className="px-4 pb-4 text-xs text-muted-2">You and the tenant each add photos and can remove only your own. Both of you see all of them, which helps when the deposit is settled.</p>
    </section>
  );
}

function Stage({ t, stage, title, photos }: { t: Tenancy; stage: "IN" | "OUT"; title: string; photos: StayPhoto[] }) {
  const { tools, uid } = useManage();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  // The photo whose bin was tapped: it asks "Remove / Keep" over the photo, and lets go after five seconds.
  const [asking, setAsking] = useState<string | null>(null);
  useEffect(() => {
    if (!asking) return;
    const timer = setTimeout(() => setAsking(null), 5000);
    return () => clearTimeout(timer);
  }, [asking]);
  const room = MAX_STAY_PHOTOS - photos.length - uploading;

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    const batch = [...files].slice(0, Math.max(0, room));
    if (files.length > batch.length) toast(`Up to ${MAX_STAY_PHOTOS} photos can be kept here.`, "error");
    setUploading((n) => n + batch.length);
    for (const file of batch) {
      try {
        const { url } = await uploadWorkerFile("stays", file);
        await tools.stayPhoto(t.id, stage, url);
      } catch (e) {
        toast(e instanceof Error ? e.message : "The photo wasn’t added.", "error");
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (input.current) input.current.value = "";
  };
  const remove = async (p: StayPhoto) => {
    setRemoving(p.url);
    try {
      await tools.stayPhoto(t.id, stage, p.url, true);
      toast("Photo removed.");
    } catch (e) {
      toast(e instanceof Error ? e.message : "The photo wasn’t removed.", "error");
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div>
      <p className="mb-2 flex items-center justify-between gap-2 text-sm font-bold">
        {title}
        <span className="text-xs font-normal text-muted-2">{photos.length} of {MAX_STAY_PHOTOS}</span>
      </p>
      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {photos.map((p) => (
          <li key={p.url} className="relative aspect-square overflow-hidden rounded-lg bg-ink/[0.05]">
            <a href={p.url} target="_blank" rel="noreferrer">
              <img src={p.url} alt={`${title} photo by ${p.byTenant ? "the tenant" : "you"}, ${dateIN(p.at)}`} loading="lazy" className="size-full object-cover" />
            </a>
            <span className="absolute inset-x-0 bottom-0 bg-ink/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">{p.byTenant ? "Tenant" : "You"} · {dateIN(p.at)}</span>
            {p.uid === uid &&
              (asking === p.url ? (
                // The second step covers the photo, so neither answer is a small target.
                <div role="group" aria-label="Remove this photo?" className="absolute inset-0 grid grid-rows-2 text-xs font-bold">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => {
                      setAsking(null);
                      void remove(p);
                    }}
                    className="bg-destructive/95 text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
                  >
                    Remove
                  </button>
                  <button type="button" onClick={() => setAsking(null)} className="bg-ink/85 text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white">
                    Keep
                  </button>
                </div>
              ) : (
                // A 40px target in the corner; the bin itself stays the small white disc.
                <button type="button" disabled={removing === p.url} onClick={() => setAsking(p.url)} className="group absolute top-0 right-0 flex size-10 items-start justify-end p-1 focus-visible:outline-none">
                  <span className="flex size-6 items-center justify-center rounded-full bg-white/90 text-ink group-focus-visible:outline-2 group-focus-visible:outline-brand">
                    {removing === p.url ? <Spinner className="size-3" aria-hidden /> : <Trash2 className="size-3" aria-hidden />}
                  </span>
                  <span className="sr-only">Remove this photo</span>
                </button>
              ))}
          </li>
        ))}
        {Array.from({ length: uploading }, (_, i) => (
          <li key={`u${i}`} className="flex aspect-square items-center justify-center rounded-lg bg-blush text-brand"><Spinner className="size-5" aria-label="Uploading photo" /></li>
        ))}
        {room > 0 && (
          <li>
            <button type="button" onClick={() => input.current?.click()} className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-ink/20 text-xs font-bold text-muted-2 hover:border-brand hover:text-brand focus-visible:outline-2 focus-visible:outline-brand">
              <Camera className="size-4" aria-hidden /> Add
            </button>
          </li>
        )}
      </ul>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void add(e.target.files)} />
    </div>
  );
}
