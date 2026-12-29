"use client";

import { ChevronRight, ImagePlus, MessageSquareWarning, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { Chip, ErrorNote, Segmented } from "@/components/ui/primitives";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cx } from "@/lib/client/cx";
import { COMPLAINT_CATEGORIES, type Complaint, type ComplaintCategory, type ComplaintMessage, type ComplaintStatus, MAX_COMPLAINT_TEXT, replyValid } from "@/lib/manage/community";
import { DAY_MS } from "@/lib/manage/models";
import type { StayRepo } from "@/lib/stay/repo";
import { MAX_COMPLAINT_PHOTOS, type MyStay, REOPEN_DAYS, canReopen, stayEnded, stayPending } from "@/lib/stay/stay";
import { InfoNote, Panel, SectionTitle, dateLabel } from "./parts";
import { Dictation } from "@/components/ui/voice-button";
import { upperMeridiem } from "@/lib/domain/format";

const CATEGORY: Record<ComplaintCategory, string> = { PLUMBING: "Plumbing", ELECTRICITY: "Electricity", CLEANING: "Cleaning", FOOD: "Food", FURNITURE: "Furniture", WIFI: "Wi-Fi", OTHER: "Other" };
const STATUS: Record<ComplaintStatus, { label: string; style: string }> = {
  OPEN: { label: "Open", style: "bg-blush-2 text-brand-dark" },
  IN_PROGRESS: { label: "In progress", style: "bg-warn-bg text-warn" },
  RESOLVED: { label: "Resolved", style: "bg-ok-bg text-ok" },
};

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
const timeLabel = (ms: number) => upperMeridiem(new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));

function StatusPill({ status }: { status: ComplaintStatus }) {
  return <span className={cx("inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold", STATUS[status].style)}>{STATUS[status].label}</span>;
}

/**
 * The tenant's complaints about their stay: raise one (to the owner and caretaker, or about the
 * caretaker to the owner only), follow its status, reply on it and reopen it within a week.
 * A tenant only ever sees and writes on complaints they raised.
 */
export function StayComplaints({ stay, repo, uid, now }: { stay: MyStay; repo: StayRepo; uid: string; now: number }) {
  const [all, setAll] = useState<Complaint[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [raising, setRaising] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // A complaint kept on this device until the connection is back: said here once its form has closed.
  const [pending, setPending] = useState<string | null>(null);
  const ended = stayEnded(stay);

  useEffect(
    () =>
      repo.observeMyComplaints(
        uid,
        (list) => {
          setAll(list);
          setFailed(false);
        },
        () => setFailed(true),
      ),
    [repo, uid],
  );

  // Complaints of an earlier stay stay with that stay.
  const mine = (all ?? []).filter((c) => c.tenancyId === stay.tenancy.id);
  const open = mine.find((c) => c.id === openId) ?? null;

  return (
    <section aria-labelledby="complaints" className="flex flex-col gap-3">
      <SectionTitle
        id="complaints"
        action={
          !ended && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPending(null);
                setRaising(true);
              }}
            >
              <MessageSquareWarning aria-hidden /> Raise issue
            </Button>
          )
        }
      >
        Complaints
      </SectionTitle>

      {pending && <InfoNote>{pending}</InfoNote>}

      {failed ? (
        <ErrorNote>Couldn’t load your complaints. Check your connection and reload the page.</ErrorNote>
      ) : all === null ? (
        <div className="h-20 animate-pulse rounded-[20px] bg-surface" role="status" aria-label="Loading your complaints" />
      ) : mine.length === 0 ? (
        <Panel tone="soft">
          <p className="text-[13px] leading-relaxed font-medium text-muted-2">
            {ended
              ? "You raised no complaints during this stay."
              : stay.hasCaretaker
                ? "Something broken or not right? Raise an issue and your owner and the caretaker are told at once. You see their replies here."
                : "Something broken or not right? Raise an issue and your owner is told at once. You see their replies here."}
          </p>
        </Panel>
      ) : (
        <Panel className="divide-y divide-line py-1">
          {mine.map((c) => (
            <button key={c.id} type="button" onClick={() => setOpenId(c.id)} className="flex w-full items-center gap-3 py-3 text-left hover:opacity-80">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold">{c.aboutCaretaker ? "About the caretaker" : CATEGORY[c.category]}</span>
                  <StatusPill status={c.status} />
                  {c.status !== "RESOLVED" && c.lastByOwner && <span className="text-[11px] font-extrabold text-info">New reply</span>}
                </span>
                <span className="line-clamp-2 text-[13px] leading-snug text-muted-2">{c.text}</span>
                <span className="text-xs font-medium text-muted-foreground">Updated {timeLabel(c.updatedAt)}</span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </Panel>
      )}

      {raising && <RaiseDialog stay={stay} repo={repo} onClose={() => setRaising(false)} onPending={setPending} />}
      {open && <ThreadDialog complaint={open} repo={repo} now={now} ended={ended} onClose={() => setOpenId(null)} />}
    </section>
  );
}

/** "Raise issue": what it is about, the category, the problem in words and up to three photos. */
function RaiseDialog({ stay, repo, onClose, onPending }: { stay: MyStay; repo: StayRepo; onClose: () => void; onPending: (message: string) => void }) {
  const toast = useToast();
  // One id for as long as this form is open: sending it twice is then one complaint, not two.
  const [id] = useState(() => repo.newId());
  // Set at once (state waits for a render), so two taps in a row are one send.
  const sending = useRef(false);
  const [about, setAbout] = useState<"room" | "caretaker">("room");
  const [category, setCategory] = useState<ComplaintCategory | null>(null);
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const kept = useRef(photos);

  useEffect(() => {
    kept.current = photos;
  }, [photos]);
  // The previews are released when the dialog goes.
  useEffect(() => () => kept.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const aboutCaretaker = stay.hasCaretaker && about === "caretaker";
  const body = text.trim();

  const add = (files: FileList | null) => {
    const room = MAX_COMPLAINT_PHOTOS - photos.length;
    const picked = Array.from(files ?? []).slice(0, room);
    setPhotos((p) => [...p, ...picked.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
  };
  const remove = (url: string) => {
    URL.revokeObjectURL(url);
    setPhotos((p) => p.filter((x) => x.url !== url));
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    if (!aboutCaretaker && category === null) {
      setError("Choose what kind of problem it is.");
      return;
    }
    if (body === "") {
      setError("Describe the problem, so your owner knows what to fix.");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const { uploadStayFile } = await import("@/lib/stay/client");
      const links: string[] = [];
      for (const p of photos) links.push(await uploadStayFile("complaints", p.file));
      await repo.raiseComplaint(stay, { category: category ?? "OTHER", text: body, photos: links, aboutCaretaker }, id);
      toast(aboutCaretaker ? "Sent to your owner." : stay.hasCaretaker ? "Sent to your owner and the caretaker." : "Sent to your owner.");
      onClose();
    } catch (err) {
      // Still queued on this device: it is raised, so the form goes and nothing asks for it again.
      if (stayPending(err)) {
        onPending(err.message);
        onClose();
      } else setError(errorText(err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <AppDialog open onClose={onClose} title="Raise issue" wide>
      <form onSubmit={send} className="mt-4 flex flex-col gap-5" noValidate>
        {stay.hasCaretaker && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold">What is it about?</span>
            <Segmented
              label="What is it about?"
              value={about}
              onChange={setAbout}
              options={[
                { value: "room", label: "My room or the place" },
                { value: "caretaker", label: "The caretaker" },
              ]}
            />
            {aboutCaretaker && (
              <p className="flex items-start gap-2 rounded-xl bg-info-bg px-3.5 py-3 text-[13px] leading-relaxed font-semibold text-info">
                <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                Only your owner sees this. The caretaker can’t see it and isn’t told.
              </p>
            )}
          </div>
        )}

        {!aboutCaretaker && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold">Kind of problem</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of problem">
              {COMPLAINT_CATEGORIES.map((c) => (
                <Chip key={c} selected={category === c} onClick={() => setCategory(c)}>
                  {CATEGORY[c]}
                </Chip>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="complaint-text" className="text-sm font-bold">
            {aboutCaretaker ? "What happened?" : "What’s the problem?"}
          </label>
          <Dictation value={text} onChange={setText} maxLength={MAX_COMPLAINT_TEXT}>
            <Textarea
              id="complaint-text"
              value={text}
              maxLength={MAX_COMPLAINT_TEXT}
              onChange={(e) => setText(e.target.value)}
              placeholder={aboutCaretaker ? "Say what happened and when." : "e.g. The bathroom tap has been leaking since Monday."}
            />
          </Dictation>
          <span className="self-end text-xs font-medium text-muted-foreground">
            {text.length} / {MAX_COMPLAINT_TEXT}
          </span>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-bold">
            Photos <span className="font-medium text-muted-foreground">(optional, up to {MAX_COMPLAINT_PHOTOS})</span>
          </span>
          <input
            ref={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-label="Add photos"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
          <div className="flex flex-wrap gap-2.5">
            {photos.map((p, i) => (
              <span key={p.url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
                <img src={p.url} alt={`Photo ${i + 1}`} className="size-20 rounded-xl object-cover" />
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => remove(p.url)}
                  className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-ink text-white hover:bg-black"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </span>
            ))}
            {photos.length < MAX_COMPLAINT_PHOTOS && (
              <button
                type="button"
                onClick={() => picker.current?.click()}
                className="flex size-20 flex-col items-center justify-center gap-1 rounded-xl border-[1.5px] border-dashed border-input text-xs font-bold text-muted-2 hover:border-brand hover:text-brand"
              >
                <ImagePlus aria-hidden className="size-5" />
                Add
              </button>
            )}
          </div>
        </div>

        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex flex-col gap-2.5 sm:flex-row-reverse">
          <Button type="submit" className="sm:flex-1" loading={busy}>
            {aboutCaretaker ? "Send to owner" : "Raise issue"}
          </Button>
          <Button type="button" variant="neutral" className="sm:flex-1" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

/** One complaint: what was raised, the replies from both sides, a reply box, and Reopen for a week after Resolved. */
function ThreadDialog({ complaint: c, repo, now, ended, onClose }: { complaint: Complaint; repo: StayRepo; now: number; ended: boolean; onClose: () => void }) {
  const toast = useToast();
  const [messages, setMessages] = useState<ComplaintMessage[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"reply" | "reopen" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  // One id per reply being written: a second send of the same text is the same message. A new one
  // is taken once the reply has gone (or is queued), for the next reply.
  const [replyId, setReplyId] = useState(() => repo.newId());
  // Set at once (state waits for a render), so two taps in a row are one send.
  const sending = useRef(false);

  useEffect(
    () =>
      repo.observeMessages(
        c.id,
        setMessages,
        () => setMessages([]),
      ),
    [repo, c.id],
  );

  const reply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending.current || busy || !replyValid(text)) return;
    sending.current = true;
    setBusy("reply");
    setError(null);
    setPending(null);
    const sent = () => {
      setText("");
      setReplyId(repo.newId());
    };
    try {
      await repo.replyToComplaint(c, text, replyId);
      sent();
    } catch (err) {
      if (stayPending(err)) {
        setPending(err.message);
        sent();
      } else setError(errorText(err));
    } finally {
      sending.current = false;
      setBusy(null);
    }
  };

  const reopen = async () => {
    if (busy) return;
    setBusy("reopen");
    setError(null);
    setPending(null);
    try {
      await repo.reopenComplaint(c);
      toast("Reopened. Your owner is told.");
    } catch (err) {
      if (stayPending(err)) setPending(err.message);
      else setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const resolved = c.status === "RESOLVED";
  return (
    <AppDialog open onClose={onClose} title={c.aboutCaretaker ? "About the caretaker" : CATEGORY[c.category]} description={`Raised on ${dateLabel(c.createdAt)}`} wide>
      <div className="mt-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status={c.status} />
          {c.aboutCaretaker && <span className="text-xs font-bold text-info">Only your owner sees this</span>}
        </div>
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{c.text}</p>
        {c.photos.length > 0 && (
          <div className="flex flex-wrap gap-2.5">
            {c.photos.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element -- a remote photo from the tenant's upload folder */}
                <img src={url} alt={`Photo ${i + 1} of the problem`} className="size-20 object-cover" loading="lazy" />
              </a>
            ))}
          </div>
        )}

        {messages === null ? (
          <div className="h-12 animate-pulse rounded-xl bg-surface" role="status" aria-label="Loading replies" />
        ) : (
          messages.length > 0 && (
            <ul className="flex flex-col gap-2.5 border-t border-line pt-4">
              {messages.map((m) => (
                <li key={m.id} className={cx("flex max-w-[88%] flex-col gap-1 rounded-2xl px-3.5 py-2.5", m.fromOwner ? "self-start bg-surface" : "self-end bg-blush")}>
                  <span className="text-[11px] font-extrabold text-muted-2">
                    {m.fromOwner ? "Owner’s side" : "You"} · {timeLabel(m.at)}
                  </span>
                  <span className="text-sm leading-relaxed whitespace-pre-wrap">{m.text}</span>
                </li>
              ))}
            </ul>
          )
        )}

        {error && <ErrorNote>{error}</ErrorNote>}
        {pending && <InfoNote>{pending}</InfoNote>}

        {resolved ? (
          canReopen(c, now) ? (
            <div className="flex flex-col gap-2.5 rounded-2xl bg-surface-2 p-4">
              <p className="text-[13px] leading-relaxed font-medium text-muted-2">
                Not fixed? You can reopen it until {dateLabel((c.resolvedAt ?? now) + REOPEN_DAYS * DAY_MS)}.
              </p>
              <Button variant="outline" size="sm" loading={busy === "reopen"} onClick={reopen}>
                Reopen complaint
              </Button>
            </div>
          ) : (
            <p className="text-[13px] font-medium text-muted-foreground">
              {ended ? "This complaint is closed." : `Resolved more than ${REOPEN_DAYS} days ago. If it’s back, raise a new issue.`}
            </p>
          )
        ) : (
          <form onSubmit={reply} className="flex flex-col gap-2.5 border-t border-line pt-4">
            <label htmlFor="complaint-reply" className="text-sm font-bold">
              Reply
            </label>
            <Dictation value={text} onChange={setText} maxLength={MAX_COMPLAINT_TEXT}>
              <Textarea id="complaint-reply" className="min-h-20" value={text} maxLength={MAX_COMPLAINT_TEXT} onChange={(e) => setText(e.target.value)} placeholder="Add a detail or answer your owner." />
            </Dictation>
            <Button type="submit" size="sm" className="self-end" loading={busy === "reply"} disabled={!replyValid(text)}>
              Send reply
            </Button>
          </form>
        )}
      </div>
    </AppDialog>
  );
}
