"use client";

import { Pin, PinOff, Plus } from "lucide-react";
import { useState } from "react";
import { Select } from "@/components/admin/select";
import { CardHead, ConfirmButton, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { DialogActions, useFormCheck } from "@/components/manage/dialog-form";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { LiveNote, useLiveRetry } from "@/components/manage/premium-ui";
import { Problem, Screen, Toolbar, buildingOptions, dateIN, fromDateInput, toDateInput } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { type BoardNotice, DEFAULT_BOARD_DAYS, MAX_BOARD_DAYS, MAX_BOARD_TEXT, boardExpiry, liveBoard } from "@/lib/manage/community";
import { DAY_MS } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";
import { Dictation } from "@/components/ui/voice-button";
import { DatePicker } from "@/components/ui/date-picker";

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export default function Notices() {
  return (
    <Screen title="Notice board" description="Short notices for a property’s tenants: a water cut, a festival, a rule.">
      {(d) => <Board d={d} />}
    </Screen>
  );
}

function Board({ d }: { d: Dashboard }) {
  const { tools, scope, scopeKey, now } = useManage();
  const { busy, run } = useManageAction();
  const board = useLiveRetry<BoardNotice[]>((onData, onError) => tools.observeBoard(scope, onData, onError), `board:${scopeKey}`);
  const [posting, setPosting] = useState(false);

  if (d.buildings.length === 0) {
    return (
      <EmptyState title="Add a property first">
        A notice goes to the tenants of one property.
        <span className="mt-5 flex justify-center"><ButtonLink href="/manage/properties" size="sm">Go to properties</ButtonLink></span>
      </EmptyState>
    );
  }
  const live = liveBoard(board.data ?? [], now);

  return (
    <>
      <Toolbar>
        <p className="text-sm text-muted-2">
          {live.length > 0 && <><span className="font-semibold text-ink">{live.length === 1 ? "1 notice" : `${live.length} notices`}</span> on the board. </>}
          Tenants on the EasyStay app see them under My Stay and get a notification.
        </p>
        <Button size="sm" onClick={() => setPosting(true)}><Plus aria-hidden /> Post a notice</Button>
      </Toolbar>
      {/* The error (with Try again), or that the board is loading: without it the page looks empty until the notices arrive. */}
      <LiveNote live={board} what="the notice board" />
      {board.data !== null && live.length === 0 && <EmptyState title="Nothing on the board">Post a notice and it shows to the property’s tenants until the day you pick.</EmptyState>}

      {/* Each property's board, its notices as cards: pinned first, then the newest. */}
      <div className="space-y-4">
        {d.buildings.map(({ building }) => {
          const notices = live.filter((n) => n.buildingId === building.id);
          if (notices.length === 0) return null;
          return (
            <section key={building.id} className="admin-card @container rounded-2xl">
              <CardHead title={building.name} icon={Pin} right={<span className="text-xs text-muted-2">{notices.length === 1 ? "1 notice" : `${notices.length} notices`}</span>} />
              <ul className="grid gap-3 p-4 @[40rem]:grid-cols-2 @[66rem]:grid-cols-3">
                {notices.map((n) => {
                  // Whole days from today to the last day it shows (it ends at that day's midnight).
                  const left = Math.round((startOfDay(n.expiresAt - 1) - startOfDay(now)) / DAY_MS);
                  return (
                    <li key={n.id} className={`flex flex-col rounded-xl border p-4 text-sm ${n.pinned ? "border-info/30 bg-info-bg/50" : "border-ink/[0.08] bg-white/60"}`}>
                      {n.pinned && (
                        <span className="mb-2 flex items-center gap-1.5 text-xs font-bold text-info">
                          <Pin className="size-3.5" aria-hidden /> Pinned to the top
                        </span>
                      )}
                      <p className="flex-1 whitespace-pre-wrap">{n.text}</p>
                      <span className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-2">
                        Posted {dateIN(n.createdAt)} · until {dateIN(n.expiresAt)}
                        {left <= 2 && <Pill tone="amber">{left <= 0 ? "Last day today" : left === 1 ? "Ends tomorrow" : "Ends in 2 days"}</Pill>}
                      </span>
                      <span className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-ink/[0.07] pt-3">
                        <Button size="xs" variant="neutral" disabled={busy} onClick={() => void run(() => tools.setNoticePinned(n, !n.pinned), n.pinned ? "Unpinned." : "Pinned to the top.")}>
                          {n.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />} {n.pinned ? "Unpin" : "Pin"}
                        </Button>
                        <ConfirmButton size="xs" confirmText="Yes, remove" disabled={busy} onConfirm={() => void run(() => tools.deleteNotice(n), "Notice removed.")}>Remove</ConfirmButton>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {posting && <PostDialog d={d} onClose={() => setPosting(false)} />}
    </>
  );
}

/** Writes a notice for one property's tenants and says how long it stays on the board. */
function PostDialog({ d, onClose }: { d: Dashboard; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const { form, checked, refuse } = useFormCheck();
  const [buildingId, setBuildingId] = useState(d.buildings[0].building.id);
  const [text, setText] = useState("");
  const [pinned, setPinned] = useState(false);
  const [until, setUntil] = useState(toDateInput(now + DEFAULT_BOARD_DAYS * DAY_MS));
  const day = fromDateInput(until);
  const building = d.buildings.find((b) => b.building.id === buildingId)?.building;
  const valid = text.trim() !== "" && text.trim().length <= MAX_BOARD_TEXT && day !== null && boardExpiry(day, now) !== null;
  // A day outside the allowed range is said straight away; what is missing, once they try to post.
  const errors = {
    text: checked && text.trim() === "" ? "Write the notice." : undefined,
    until: day !== null && boardExpiry(day, now) === null ? `Choose a day from today up to ${MAX_BOARD_DAYS} days ahead.` : checked && day === null ? "Choose the last day to show it." : undefined,
  };
  const post = async () => {
    if (!building || !day || !valid) return refuse();
    if (await run(() => tools.postNotice(building, text, pinned, day), "Notice posted.")) onClose();
  };
  const many = d.buildings.length > 1;

  const untilField = (
    <Field label="Show until" hint={errors.until ? undefined : `Up to ${MAX_BOARD_DAYS} days from today.`}>
      <DatePicker className={field} value={until} min={toDateInput(now)} max={toDateInput(now + MAX_BOARD_DAYS * DAY_MS)} aria-invalid={!!errors.until || undefined} onChange={setUntil} />
      <Problem>{errors.until}</Problem>
    </Field>
  );
  const pinBox = (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-ink/10 bg-white/60 p-3 text-sm">
      <Checkbox checked={pinned} onCheckedChange={(v) => setPinned(v === true)} className="mt-0.5" />
      <span>
        <span className="block font-semibold">Pin to the top</span>
        <span className="block text-xs text-muted-2">It stays above newer notices.</span>
      </span>
    </label>
  );

  return (
    <AppDialog open onClose={onClose} title="Post a notice" description={many ? "Every tenant of the property on the EasyStay app is told." : `Every tenant of ${building?.name ?? "the property"} on the EasyStay app is told.`} wide>
      <form
        ref={form}
        noValidate
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        <Field label="Notice" hint={errors.text ? undefined : `${text.trim().length} of ${MAX_BOARD_TEXT} characters`}>
          <Dictation value={text} onChange={setText} maxLength={MAX_BOARD_TEXT}>
            <textarea className={`${field} h-28 resize-y py-2`} maxLength={MAX_BOARD_TEXT} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Water supply is off tomorrow, 10 am to 2 pm." aria-invalid={!!errors.text || undefined} />
          </Dictation>
          <Problem>{errors.text}</Problem>
        </Field>
        {many ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Property">
                <Select value={buildingId} onChange={setBuildingId} options={buildingOptions(d)} />
              </Field>
              {untilField}
            </div>
            {pinBox}
          </>
        ) : (
          <div className="grid items-start gap-4 sm:grid-cols-2">
            {untilField}
            <div className="sm:pt-5">{pinBox}</div>
          </div>
        )}
        <DialogActions onClose={onClose} busy={busy}>Post notice</DialogActions>
      </form>
    </AppDialog>
  );
}
