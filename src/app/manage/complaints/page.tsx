"use client";

/* eslint-disable @next/next/no-img-element -- complaint photos live on the Worker's storage host */
import { MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CardHead, EmptyState, Pill, Segmented } from "@/components/admin/ui";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { useView } from "@/components/manage/parts";
import { Screen, Toolbar, dateIN } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button } from "@/components/ui/button";
import { COMPLAINT_STATUSES, type Complaint, type ComplaintCategory, type ComplaintMessage, type ComplaintStatus, MAX_COMPLAINT_TEXT, complaintIsOpen, complaintWaiting, complaintsNewestFirst, replyValid } from "@/lib/manage/community";
import { spaceTitle } from "@/lib/manage/models";
import { type Dashboard, findUnit } from "@/lib/manage/views";

const CATEGORY: Record<ComplaintCategory, string> = { PLUMBING: "Plumbing", ELECTRICITY: "Electricity", CLEANING: "Cleaning", FOOD: "Food", FURNITURE: "Furniture", WIFI: "Wi-Fi", OTHER: "Other" };
const STATUS: Record<ComplaintStatus, { label: string; tone: "red" | "amber" | "green" }> = {
  OPEN: { label: "Open", tone: "red" },
  IN_PROGRESS: { label: "In progress", tone: "amber" },
  RESOLVED: { label: "Resolved", tone: "green" },
};
const VIEWS = ["open", "resolved", "all"] as const;
const time = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function Complaints() {
  return (
    <Screen title="Complaints" description="What tenants raised from the app, and your answers.">
      {(d) => <List d={d} />}
    </Screen>
  );
}

function List({ d }: { d: Dashboard }) {
  const { complaints } = useManage();
  const [view, setView] = useView(VIEWS, "open");
  const [openId, setOpenId] = useState<string | null>(null);
  const all = complaintsNewestFirst(complaints);
  const shown = all.filter((c) => (view === "all" ? true : view === "open" ? complaintIsOpen(c) : !complaintIsOpen(c)));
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
      </Toolbar>
      <section className="admin-card rounded-2xl">
        <CardHead title={view === "open" ? "Open complaints" : view === "resolved" ? "Resolved" : "All complaints"} icon={MessageSquareWarning} right={<span className="text-xs text-muted-2">{shown.length}</span>} />
        {shown.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-2">{view === "open" ? "Nothing is open." : "Nothing here yet."}</p>
        ) : (
          <ul className="divide-y divide-ink/[0.07]">
            {shown.map((c) => {
              const { t, place } = who(c);
              return (
                <li key={c.id}>
                  <button type="button" onClick={() => setOpenId(c.id)} className="flex w-full flex-wrap items-start justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-white/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 font-bold">
                        {CATEGORY[c.category]}
                        <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
                        {complaintWaiting(c) && <Pill tone="blue">Waiting for you</Pill>}
                        {c.aboutCaretaker && <Pill>About the caretaker</Pill>}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-ink/80">{c.text}</span>
                      <span className="mt-1 block text-xs text-muted-2">{t?.name || "A tenant"} · {place}</span>
                    </span>
                    <span className="text-xs whitespace-nowrap text-muted-2">{dateIN(c.updatedAt || c.createdAt)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {open && <Thread c={open} tenantId={who(open).t?.id ?? null} tenantName={who(open).t?.name || "The tenant"} place={who(open).place} onClose={() => setOpenId(null)} />}
    </>
  );
}

function Thread({ c, tenantId, tenantName, place, onClose }: { c: Complaint; tenantId: string | null; tenantName: string; place: string; onClose: () => void }) {
  const { tools } = useManage();
  const { busy, run } = useManageAction();
  const messages = useLive<ComplaintMessage[]>((onData, onError) => tools.observeMessages(c.id, onData, onError), `messages:${c.id}`);
  const [text, setText] = useState("");
  const send = async () => {
    if (await run(() => tools.replyToComplaint(c, text))) setText("");
  };

  return (
    <AppDialog open onClose={onClose} title={`${CATEGORY[c.category]} complaint`} description={`${tenantName} · ${place} · raised ${dateIN(c.createdAt)}`} wide>
      <div className="mt-4 space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented label="Status" options={COMPLAINT_STATUSES.map((s) => [s, STATUS[s].label] as const)} value={c.status} onChange={(s) => void run(() => tools.setComplaintStatus(c, s), `Marked ${STATUS[s].label.toLowerCase()}.`)} />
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
            {messages.data!.map((m) => (
              <li key={m.id} className={`flex ${m.fromOwner ? "justify-end" : "justify-start"}`}>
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
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label htmlFor="complaint-reply" className="block text-xs font-bold text-muted-2">Your reply</label>
          <textarea id="complaint-reply" rows={3} maxLength={MAX_COMPLAINT_TEXT} value={text} onChange={(e) => setText(e.target.value)} placeholder={complaintIsOpen(c) ? "The plumber comes tomorrow morning." : "Reply to reopen the conversation."} className="admin-field w-full rounded-xl px-3 py-2 text-sm text-ink outline-none focus:border-coral/60 focus:bg-white focus:ring-4 focus:ring-coral/15" />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>Close</Button>
            <Button type="submit" size="sm" loading={busy} disabled={!replyValid(text)}>Send reply</Button>
          </div>
        </form>
      </div>
    </AppDialog>
  );
}
