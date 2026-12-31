"use client";

import { Building2, KeyRound, Mail, PauseCircle } from "lucide-react";
import Link from "@/components/ui/link";
import { useCallback, useEffect, useState } from "react";
import { CardHead, ConfirmButton, EmptyState, ErrorCallout, Pill } from "@/components/admin/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import type { Building } from "@/lib/manage/models";
import { type CaretakerInvite, TENANT_CANT_CARETAKE } from "@/lib/manage/repo";
import { useManage, useManageAction } from "./manage-context";

const forOwner = (name: string) => `Managing for ${name || "the owner"}`;

/** "Managing for Asha" on a place the signed-in person looks after for its owner; nothing on their own. */
export function ManagingFor({ building, className = "" }: { building: Building; className?: string }) {
  const { owns } = useManage();
  if (owns(building)) return null;
  return <span className={className}>{forOwner(building.ownerName)}</span>;
}

/** In place of a page that is the owner's alone, for someone who looks after the place for them. */
export const OwnerOnly = ({ title = "Only the owner can do this", children }: { title?: string; children: React.ReactNode }) => <EmptyState title={title}>{children}</EmptyState>;

const TONE = { invite: "bg-blush text-brand", working: "bg-ok-bg text-ok", paused: "bg-pause-bg text-pause" } as const;

/**
 * One place: its icon in the colour of where it stands, its name and area, and what can be done.
 * `below` is a rarer action on a line of its own, so a long label never squeezes the name on a phone.
 */
const Place = ({ tone, name, line, right, below }: { tone: keyof typeof TONE; name: React.ReactNode; line: string; right: React.ReactNode; below?: React.ReactNode }) => (
  <li className="px-5 py-3.5">
    <div className="flex items-center gap-3">
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${TONE[tone]}`} aria-hidden>
        {tone === "invite" ? <Mail className="size-4" /> : tone === "paused" ? <PauseCircle className="size-4" /> : <Building2 className="size-4" />}
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span className="block truncate font-bold">{name}</span>
        <span className="block text-muted-2">{line}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">{right}</span>
    </div>
    {below && <div className="mt-2 flex justify-end">{below}</div>}
  </li>
);

/**
 * Places owners asked the signed-in person to look after: the invites waiting for their answer
 * (sent to the email they sign in with), the places they manage now, and the ones on hold because
 * the owner's plan lapsed. `links` off where the dashboard isn't open yet (the sign-in gate).
 * Someone living in a place as a tenant still sees their invites, without Accept: a tenant can't
 * also be a caretaker (the Worker refuses it, and says so with the list).
 */
export function CaretakingPanel({ links = true }: { links?: boolean }) {
  const { repo, caring, email, livingAsTenant } = useManage();
  const { busy, run } = useManageAction();
  const [invites, setInvites] = useState<CaretakerInvite[] | null>(null);
  const [blockedByWorker, setBlockedByWorker] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);

  const load = useCallback(
    () =>
      repo.caretakerInvites().then(
        (r) => {
          setInvites(r.invites);
          setBlockedByWorker(r.blockedAsTenant);
          setFailed(null);
        },
        (e: unknown) => setFailed(e instanceof Error ? e.message : "Couldn’t load your invites."),
      ),
    [repo],
  );
  useEffect(() => void load(), [load]);

  const accept = async (i: CaretakerInvite) => {
    setAccepting(i.buildingId);
    const ok = await run(() => repo.acceptCaretaker(i.buildingId), `You can now manage ${i.name || "this place"}.`);
    setAccepting(null);
    // Accepted: it shows under the places below by itself. Refused: the invite may be gone.
    if (ok) setInvites((all) => all?.filter((x) => x.buildingId !== i.buildingId) ?? null);
    else void load();
  };

  const working = caring?.working ?? [];
  const paused = caring?.paused ?? [];
  const blocked = blockedByWorker || livingAsTenant === true;

  /** The caretaker takes themselves off a place: two clicks, and the row goes by itself once it is saved. */
  const leave = (b: Building) => (
    <ConfirmButton
      size="xs"
      confirmText="Yes, stop"
      disabled={busy}
      onConfirm={() => void run(() => repo.leaveCaretaking(b.id), `You no longer look after ${b.name || "this place"}. Its owner can invite you again.`)}
    >
      Stop looking after this place
    </ConfirmButton>
  );

  return (
    <>
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Invites" icon={KeyRound} right={email ? <span className="max-w-[11rem] truncate text-xs text-muted-2 sm:max-w-[16rem]">For {email}</span> : undefined} />
        {failed ? (
          <div className="px-5 py-4">
            <ErrorCallout>{failed}</ErrorCallout>
            <Button size="sm" variant="neutral" onClick={() => void load()}>Try again</Button>
          </div>
        ) : invites === null ? (
          <p className="px-5 py-4 text-sm text-muted-2" aria-busy>Looking for invites…</p>
        ) : invites.length === 0 ? (
          <div className="flex items-start gap-3 px-5 py-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ink/[0.04] text-muted-2" aria-hidden>
              <Mail className="size-4" />
            </span>
            <p className="max-w-[60ch] text-sm text-muted-2">
              {/* With no invites the Worker can't say "tenant", so until the stay check answers, no advice. */}
              {blocked
                ? `No invites${email ? ` for ${email}` : ""}. You’re living in a place as a tenant on EasyStay, so you can’t also be a caretaker while your stay lasts.`
                : livingAsTenant === null
                  ? `No invites${email ? ` for ${email}` : ""}.`
                  : `No invites${email ? ` for ${email}` : ""}. Ask the owner to invite the email you signed in with: they add it under Caretakers on their property.`}
            </p>
          </div>
        ) : (
          <>
            {blocked && (
              <div className="border-b border-ink/[0.07] px-5 py-3">
                <p className="max-w-[65ch] text-sm text-muted-2">{TENANT_CANT_CARETAKE}</p>
              </div>
            )}
            <ul className="divide-y divide-ink/[0.07]">
              {invites.map((i) => (
                <Place
                  key={i.buildingId}
                  tone="invite"
                  name={i.name || "A property"}
                  line={[i.area, forOwner(i.ownerName)].filter(Boolean).join(" · ")}
                  right={blocked ? <Pill>Waiting</Pill> : <Button size="sm" loading={accepting === i.buildingId} disabled={busy} onClick={() => void accept(i)}>Accept</Button>}
                />
              ))}
            </ul>
          </>
        )}
      </section>

      {working.length > 0 && (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="Places you look after" icon={Building2} tint="#16803c" right={<span className="text-xs text-muted-2">{working.length} {working.length === 1 ? "place" : "places"}</span>} />
          <ul className="divide-y divide-ink/[0.07]">
            {working.map((b) => (
              <Place
                key={b.id}
                tone="working"
                name={links ? <Link href={`/manage/properties/${b.id}`} className="text-ink hover:text-brand-dark">{b.name}</Link> : b.name}
                line={[b.location.locality, forOwner(b.ownerName)].filter(Boolean).join(" · ")}
                right={
                  <>
                    <Pill tone="green">Has access</Pill>
                    {links && <ButtonLink href={`/manage/properties/${b.id}`} size="xs" variant="neutral" className="hidden sm:inline-flex">Open</ButtonLink>}
                  </>
                }
                below={leave(b)}
              />
            ))}
          </ul>
        </section>
      )}

      {paused.length > 0 && (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="Paused" icon={PauseCircle} tint="#6b7280" right={<span className="text-xs text-muted-2">{paused.length} {paused.length === 1 ? "place" : "places"}</span>} />
          <div className="border-b border-ink/[0.07] px-5 py-3">
            <p className="max-w-[65ch] text-sm text-muted-2">The owner’s Pro plan isn’t active, so you can’t manage these places for now. They open again by themselves when it is.</p>
          </div>
          <ul className="divide-y divide-ink/[0.07]">
            {paused.map((b) => (
              <Place key={b.id} tone="paused" name={b.name} line={[b.location.locality, forOwner(b.ownerName)].filter(Boolean).join(" · ")} right={<Pill>Paused</Pill>} below={leave(b)} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
