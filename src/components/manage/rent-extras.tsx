"use client";

import { BellRing, IndianRupee } from "lucide-react";
import Link from "next/link";
import { CardHead, ConfirmButton } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import type { RentMonth } from "@/lib/manage/extras";
import { monthLabel, spaceTitle } from "@/lib/manage/models";
import { type Dashboard, findUnit } from "@/lib/manage/views";
import { useManage, useManageAction } from "./manage-context";
import { dateIN, rupees } from "./ui";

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

function Row({ r, d }: { r: RentMonth; d: Dashboard }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const t = d.tenancies.find((x) => x.id === r.tenancyId) ?? null;
  const u = t ? findUnit(d, t.unitId) : null;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="min-w-0">
        <span className="block font-bold">
          {t ? <Link href={`/manage/tenants/${t.id}`} className="text-ink hover:text-brand-dark">{t.name || "No name"}</Link> : "A tenant"}
          <span className="ml-2 font-semibold tabular-nums">{rupees(r.amount)}</span>
          <span className="ml-2 font-normal text-muted-2">for {monthLabel(r.month)}</span>
        </span>
        <span className="block text-xs text-muted-2">
          {[u ? `${u.building.name}, ${spaceTitle(u.unit, t!.bed)}` : null, r.sentAt ? `reported ${dateIN(r.sentAt)}` : null].filter(Boolean).join(" · ")}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {r.utr ? <span>UPI reference <strong className="font-mono tracking-wide tabular-nums">{r.utr}</strong></span> : <span className="text-muted-2">No reference number</span>}
          {r.proof && <a href={r.proof} target="_blank" rel="noreferrer" className="font-bold">See the screenshot</a>}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <ConfirmButton confirmText="Yes, not received" disabled={busy} onConfirm={() => void run(() => repo.answerRent(r, false), "Marked not received. The tenant is told.")}>Not received</ConfirmButton>
        <Button size="sm" loading={busy} onClick={() => void run(() => repo.answerRent(r, true), "Marked paid.")}>Received</Button>
      </span>
    </li>
  );
}

/** One in-app reminder to everyone with rent pending (once a day each). */
export function RemindAllButton({ pending }: { pending: number }) {
  const { repo } = useManage();
  const { busy, run } = useManageAction();
  const toast = useToast();
  if (pending === 0) return null;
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
  return (
    <Button size="sm" variant="neutral" loading={busy} onClick={() => void go()}>
      <BellRing aria-hidden /> Remind all
    </Button>
  );
}
