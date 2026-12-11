"use client";

import { Pin, PinOff, Plus } from "lucide-react";
import { useState } from "react";
import { CardHead, ConfirmButton, EmptyState, Field, Pill, field } from "@/components/admin/ui";
import { useLive, useManage, useManageAction } from "@/components/manage/manage-context";
import { Screen, Toolbar, dateIN, fromDateInput, toDateInput } from "@/components/manage/ui";
import { AppDialog } from "@/components/ui/app-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { type BoardNotice, DEFAULT_BOARD_DAYS, MAX_BOARD_DAYS, MAX_BOARD_TEXT, boardExpiry, liveBoard } from "@/lib/manage/community";
import { DAY_MS } from "@/lib/manage/models";
import type { Dashboard } from "@/lib/manage/views";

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
  const board = useLive<BoardNotice[]>((onData, onError) => tools.observeBoard(scope, onData, onError), `board:${scopeKey}`);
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
        <p className="text-sm text-muted-2">Tenants on the EasyStay app see these under My Stay and get a notification.</p>
        <Button size="sm" onClick={() => setPosting(true)}><Plus aria-hidden /> Post a notice</Button>
      </Toolbar>
      {board.error && <p role="alert" className="mb-4 text-sm font-semibold text-brand-dark">Couldn’t load the notice board: {board.error}</p>}
      {board.data !== null && live.length === 0 && <EmptyState title="Nothing on the board">Post a notice and it shows to the property’s tenants until the day you pick.</EmptyState>}
      <div className="space-y-4">
        {d.buildings.map(({ building }) => {
          const notices = live.filter((n) => n.buildingId === building.id);
          if (notices.length === 0) return null;
          return (
            <section key={building.id} className="admin-card rounded-2xl">
              <CardHead title={building.name} icon={Pin} right={<span className="text-xs text-muted-2">{notices.length}</span>} />
              <ul className="divide-y divide-ink/[0.07] text-sm">
                {notices.map((n) => (
                  <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="block whitespace-pre-wrap">{n.text}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-2">
                        {n.pinned && <Pill tone="blue">Pinned</Pill>}
                        Posted {dateIN(n.createdAt)} · shows until {dateIN(n.expiresAt)}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => tools.setNoticePinned(n, !n.pinned), n.pinned ? "Unpinned." : "Pinned to the top.")}>
                        {n.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />} {n.pinned ? "Unpin" : "Pin"}
                      </Button>
                      <ConfirmButton confirmText="Yes, remove" disabled={busy} onConfirm={() => void run(() => tools.deleteNotice(n), "Notice removed.")}>Remove</ConfirmButton>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {posting && <PostDialog d={d} onClose={() => setPosting(false)} />}
    </>
  );
}

function PostDialog({ d, onClose }: { d: Dashboard; onClose: () => void }) {
  const { tools, now } = useManage();
  const { busy, run } = useManageAction();
  const [buildingId, setBuildingId] = useState(d.buildings[0].building.id);
  const [text, setText] = useState("");
  const [pinned, setPinned] = useState(false);
  const [until, setUntil] = useState(toDateInput(now + DEFAULT_BOARD_DAYS * DAY_MS));
  const day = fromDateInput(until);
  const valid = text.trim() !== "" && text.trim().length <= MAX_BOARD_TEXT && day !== null && boardExpiry(day, now) !== null;
  const post = async () => {
    const building = d.buildings.find((b) => b.building.id === buildingId)?.building;
    if (!building || !day) return;
    if (await run(() => tools.postNotice(building, text, pinned, day), "Notice posted.")) onClose();
  };

  return (
    <AppDialog open onClose={onClose} title="Post a notice" description="Every tenant of the property on the EasyStay app is told." wide>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void post();
        }}
      >
        {d.buildings.length > 1 && (
          <Field label="Property">
            <select className={field} value={buildingId} onChange={(e) => setBuildingId(e.target.value)}>
              {d.buildings.map((b) => <option key={b.building.id} value={b.building.id}>{b.building.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Show until" hint={`Up to ${MAX_BOARD_DAYS} days from today.`}>
          <input type="date" className={field} value={until} min={toDateInput(now)} max={toDateInput(now + MAX_BOARD_DAYS * DAY_MS)} onChange={(e) => setUntil(e.target.value)} />
        </Field>
        <Field label="Notice" hint={`${text.trim().length} of ${MAX_BOARD_TEXT} characters.`} className="sm:col-span-2">
          <textarea rows={4} maxLength={MAX_BOARD_TEXT} value={text} onChange={(e) => setText(e.target.value)} placeholder="Water supply is off tomorrow, 10 am to 2 pm." className="admin-field w-full rounded-xl px-3 py-2 text-sm text-ink outline-none focus:border-coral/60 focus:bg-white focus:ring-4 focus:ring-coral/15" />
        </Field>
        <label className="flex items-center gap-3 text-sm font-semibold sm:col-span-2">
          <Checkbox checked={pinned} onCheckedChange={(v) => setPinned(v === true)} /> Pin to the top of the board
        </label>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" size="sm" loading={busy} disabled={!valid}>Post notice</Button>
        </div>
      </form>
    </AppDialog>
  );
}
