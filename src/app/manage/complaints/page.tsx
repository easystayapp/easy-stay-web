"use client";

/* eslint-disable @next/next/no-img-element -- complaint photos live on the Worker's storage host */
import { Armchair, CircleHelp, Droplets, type LucideIcon, MessageSquareWarning, Sparkles, UtensilsCrossed, Wifi, Zap } from "lucide-react";
import Link from "@/components/ui/link";
import { useEffect, useRef, useState } from "react";
import { CardHead, EmptyState, Pill, Segmented, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { useView } from "@/components/manage/parts";
import { Problem, Screen, Table, Toolbar, dateIN, td, TableOrCards } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { COMPLAINT_STATUSES, type Complaint, type ComplaintCategory, type ComplaintMessage, type ComplaintStatus, MAX_COMPLAINT_TEXT, complaintIsOpen, complaintWaiting, complaintsNewestFirst, replyValid } from "@/lib/manage/community";
import { DAY_MS, spaceTitle } from "@/lib/manage/models";
import { type Dashboard, findUnit } from "@/lib/manage/views";
import { Dictation } from "@/components/ui/voice-button";
import { upperMeridiem } from "@/lib/domain/format";

const CATEGORY: Record<ComplaintCategory, string> = { PLUMBING: "Plumbing", ELECTRICITY: "Electricity", CLEANING: "Cleaning", FOOD: "Food", FURNITURE: "Furniture", WIFI: "Wi-Fi", OTHER: "Other" };
const STATUS: Record<ComplaintStatus, { label: string; tone: "red" | "amber" | "green" }> = {
  OPEN: { label: "Open", tone: "red" },
  IN_PROGRESS: { label: "In progress", tone: "amber" },
  RESOLVED: { label: "Resolved", tone: "green" },
};
const ICON: Record<ComplaintCategory, LucideIcon> = { PLUMBING: Droplets, ELECTRICITY: Zap, CLEANING: Sparkles, FOOD: UtensilsCrossed, FURNITURE: Armchair, WIFI: Wifi, OTHER: CircleHelp };
const VIEWS = ["open", "resolved", "all"] as const;
/** "Today", "Yesterday", "3 days ago", then the date. */
const ago = (ms: number, now: number) => {
  const day = (x: number) => { const d = new Date(x); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const n = Math.round((day(now) - day(ms)) / DAY_MS);
  return n <= 0 ? "Today" : n === 1 ? "Yesterday" : n < 7 ? `${n} days ago` : dateIN(ms);
};

/** The kind of complaint as a small icon in a circle. */
function KindIcon({ c }: { c: Complaint }) {
  const Icon = ICON[c.category];
  return (
    <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${complaintIsOpen(c) ? "bg-blush text-brand" : "bg-ink/[0.06] text-muted-2"}`} aria-hidden>
      <Icon className="size-4" />
    </span>
  );
}

function StatusPills({ c }: { c: Complaint }) {
  return (
    <>
      <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
      {complaintWaiting(c) && <Pill tone="blue">Waiting for you</Pill>}
      {c.aboutCaretaker && <Pill>About the caretaker</Pill>}
    </>
  );
}
const time = (ms: number) => upperMeridiem(new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }));

export default function Complaints() {
  return (
    <Screen title="Complaints" description="What tenants raised from the app, and your answers.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

function List({ d }: { d: Dashboard }) {
  const { complaints, now } = useManage();
  const [view, setView] = useView(VIEWS, "open");
  const [openId, setOpenId] = useState<string | null>(null);
  const all = complaintsNewestFirst(complaints);
  // Those waiting for an answer come first; otherwise the latest change first.
  const shown = all
    .filter((c) => (view === "all" ? true : view === "open" ? complaintIsOpen(c) : !complaintIsOpen(c)))
    .sort((a, b) => Number(complaintWaiting(b)) - Number(complaintWaiting(a)));
  const waiting = all.filter(complaintWaiting).length;
  const open = all.find((c) => c.id === openId) ?? null;
  const who = (c: Complaint) => {
    const t = d.tenancies.find((x) => x.id === c.tenancyId) ?? null;
    const u = findUnit(d, c.unitId);
    return { t, place: u ? `${u.building.name}, ${t ? spaceTitle(u.unit, t.bed) : spaceTitle(u.unit, "UNIT")}` : "Room removed" };
  };

  if (all.length === 0) {
    return <EmptyState title="No complaints">Tenants who use the EasyStay app can raise a complaint from My Stay. You answer here and mark it resolved.</EmptyState>;
  }
  return (
    <>
      <Toolbar>
        <Segmented
          label="Which complaints"
          options={[["open", `Open (${all.filter(complaintIsOpen).length})`], ["resolved", "Resolved"], ["all", "All"]] as const}
          value={view}
          onChange={setView}
        />
        {waiting > 0 && <p className="text-sm font-semibold text-info">{waiting === 1 ? "1 complaint is waiting for your reply" : `${waiting} complaints are waiting for your reply`}</p>}
      </Toolbar>
      <section className="admin-card overflow-hidden rounded-2xl">
        <CardHead title={view === "open" ? "Open complaints" : view === "resolved" ? "Resolved" : "All complaints"} icon={MessageSquareWarning} right={<span className="text-xs text-muted-2">{shown.length}</span>} />
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">{view === "open" ? "Nothing is open." : "Nothing here yet."}</p>
        ) : (
          <div className="@container">
            {/* A table where there is room for the text; on a phone or a narrow column, a list where a tap opens the complaint. */}
            <TableOrCards
              min={56}
              table={() => (
                <div>
                  <Table head={["Complaint", "Tenant", "Status", "Last update", "Actions"]} min="56rem">
                    {shown.map((c) => <Row key={c.id} c={c} {...who(c)} onOpen={() => setOpenId(c.id)} />)}
                  </Table>
                </div>
              )}
              cards={() => (
                <ul className="divide-y divide-ink/[0.07]">
                  {shown.map((c) => {
                    const { t, place } = who(c);
                    return (
                      <li key={c.id}>
                        <button type="button" onClick={() => setOpenId(c.id)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left text-sm hover:bg-white/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                          <KindIcon c={c} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-3">
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
                                {CATEGORY[c.category]}
                                <StatusPills c={c} />
                              </span>
                              <span className="pt-0.5 text-xs whitespace-nowrap text-muted-2">{ago(c.updatedAt || c.createdAt, now)}</span>
                            </span>
                            <span className="mt-1 line-clamp-2 block text-ink/80">{c.text}</span>
                            <span className="mt-1 block text-xs text-muted-2">{t?.name || "A tenant"} · {place}</span>
                          </span>
                        </button>
                        {/* Outside the row's own button (a button can't hold another): the same step the table offers. */}
                        <div className="flex justify-end px-4 pb-3">
                          <ResolveButton c={c} size="sm" />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            />
          </div>
        )}
      </section>
      {open && <Thread c={open} tenantId={who(open).t?.id ?? null} tenantName={who(open).t?.name || "The tenant"} place={who(open).place} onClose={() => setOpenId(null)} />}
    </>
  );
}

/** Marks a complaint resolved, or opens it again, without opening it: in the table row and on the phone card. */
function ResolveButton({ c, size }: { c: Complaint; size: "xs" | "sm" }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const isOpen = complaintIsOpen(c);
  return (
    <Button size={size} variant="neutral" loading={busy} onClick={() => void run(() => tools.setComplaintStatus(c, isOpen ? "RESOLVED" : "OPEN"), isOpen ? "Marked resolved." : "Opened again.")}>
      {isOpen ? "Mark resolved" : "Open again"}
    </Button>
  );
}

function Row({ c, t, place, onOpen }: { c: Complaint; t: { id: string; name: string } | null; place: string; onOpen: () => void }) {
  const { now } = useManage();
  const isOpen = complaintIsOpen(c);
  return (
    <tr>
      <td className={`${td("first")} max-w-md`}>
        <span className="flex items-start gap-3">
          <KindIcon c={c} />
          <span className="min-w-0">
            <span className="block font-bold">{CATEGORY[c.category]}</span>
            <span className="line-clamp-2 text-ink/80">{c.text}</span>
          </span>
        </span>
      </td>
      <td className={td()}>
        {t ? <Link href={`/manage/tenants/${t.id}`} className="font-semibold text-ink hover:text-brand-dark">{t.name || "No name"}</Link> : "A tenant"}
        <span className="block text-xs text-muted-2">{place}</span>
      </td>
      <td className={td()}>
        <span className="flex flex-wrap gap-1.5">
          <StatusPills c={c} />
        </span>
      </td>
      <td className={`${td()} whitespace-nowrap`}>
        {ago(c.updatedAt || c.createdAt, now)}
        <span className="block text-xs text-muted-2">raised {dateIN(c.createdAt)}</span>
      </td>
      <td className={td("last")}>
        <span className="flex items-center justify-end gap-1.5 whitespace-nowrap">
          <Button size="xs" variant={isOpen ? "soft" : "neutral"} onClick={onOpen}>{isOpen ? "Reply" : "Open"}</Button>
          <ResolveButton c={c} size="xs" />
        </span>
      </td>
    </tr>
  );
}

function Thread({ c, tenantId, tenantName, place, onClose }: { c: Complaint; tenantId: string | null; tenantName: string; place: string; onClose: () => void }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const messages = useLive<ComplaintMessage[]>((onData, onError) => tools.observeMessages(c.id, onData, onError), `messages:${c.id}`);
  const { form, refuse } = useFormCheck();
  const [text, setText] = useState("");
  // The message is only shown after a refused send, and goes as soon as something is typed.
  const [sentEmpty, setSentEmpty] = useState(false);
  const problem = sentEmpty && text.trim() === "" ? "Write your reply." : undefined;
  // The newest message is what the owner came for: bring it into view when the thread opens, and each time one is added.
  const latest = useRef<HTMLLIElement>(null);
  const count = messages.data?.length ?? 0;
  useEffect(() => {
    if (count > 0) latest.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  const send = async () => {
    if (!replyValid(text)) {
      setSentEmpty(true);
      return refuse();
    }
    if (await run(() => tools.replyToComplaint(c, text), "Reply sent.")) {
      setText("");
      setSentEmpty(false);
    }
  };

  return (
    <AppDialog open onClose={onClose} title={`${CATEGORY[c.category]} complaint`} description={`${tenantName} · ${place} · raised ${dateIN(c.createdAt)}`} wide>
      <div className="mt-4 space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-xs font-bold" aria-hidden>Status</span>
            <Segmented label="Status" options={COMPLAINT_STATUSES.map((s) => [s, STATUS[s].label] as const)} value={c.status} onChange={(s) => void run(() => tools.setComplaintStatus(c, s), `Marked ${STATUS[s].label.toLowerCase()}.`)} />
          </span>
          {tenantId && <Link href={`/manage/tenants/${tenantId}`} className="text-xs font-bold">Open the tenant</Link>}
        </div>

        <div className="admin-well rounded-xl p-3">
          <p className="whitespace-pre-wrap">{c.text}</p>
          {c.photos.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {c.photos.map((p) => (
                <li key={p}>
                  <a href={p} target="_blank" rel="noreferrer"><img src={p} alt="Photo with the complaint" className="size-20 rounded-lg object-cover" loading="lazy" /></a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {messages.error ? (
          <p role="alert" className="font-semibold text-brand-dark">Couldn’t load the replies: {messages.error}</p>
        ) : (messages.data ?? []).length > 0 ? (
          <ol className="space-y-2">
            {messages.data!.map((m, i) => (
              <li key={m.id} ref={i === count - 1 ? latest : undefined} className={`flex scroll-mb-4 ${m.fromOwner ? "justify-end" : "justify-start"}`}>
                <span className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.fromOwner ? "bg-brand text-white" : "bg-ink/[0.06] text-ink"}`}>
                  <span className="block whitespace-pre-wrap">{m.text}</span>
                  <span className={`mt-0.5 block text-[11px] ${m.fromOwner ? "text-white/80" : "text-muted-2"}`}>{m.fromOwner ? "Your side" : tenantName} · {time(m.at)}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-muted-2">{messages.data === null ? "Loading the replies…" : "No replies yet."}</p>
        )}

        <form
          ref={form}
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div>
            <label htmlFor="complaint-reply" className="mb-1 block text-xs font-bold text-ink">Your reply</label>
            <Dictation value={text} onChange={setText} maxLength={MAX_COMPLAINT_TEXT}>
              <textarea
                id="complaint-reply"
                className={`${field} h-24 resize-y py-2`}
                maxLength={MAX_COMPLAINT_TEXT}
                value={text}
                onChange={(e) => setText(e.target.value)}
                // Ctrl or ⌘ with Enter sends, as in a chat; Enter alone stays a new line.
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder={complaintIsOpen(c) ? "e.g. The plumber comes tomorrow morning." : "Reply to reopen the conversation."}
                aria-invalid={!!problem || undefined}
              />
            </Dictation>
            {problem ? (
              <Problem>{problem}</Problem>
            ) : (
              <span className="mt-1 flex justify-between gap-3 text-xs text-muted-2">
                <span>{tenantName} sees it in the EasyStay app.</span>
                {text.trim().length > 0 && <span className="shrink-0 tabular-nums">{text.trim().length} of {MAX_COMPLAINT_TEXT.toLocaleString("en-IN")}</span>}
              </span>
            )}
          </div>
          <DialogActions onClose={onClose} busy={busy} cancel="Close">Send reply</DialogActions>
        </form>
      </div>
    </AppDialog>
  );
}
