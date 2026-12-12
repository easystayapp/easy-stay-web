"use client";

import { Building2, KeyRound } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CardHead, EmptyState, ErrorCallout, Pill } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import type { Building } from "@/lib/manage/models";
import type { CaretakerInvite } from "@/lib/manage/repo";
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

const Place = ({ icon = false, name, line, right }: { icon?: boolean; name: React.ReactNode; line: string; right: React.ReactNode }) => (
  <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3">
    <span className="flex min-w-0 items-center gap-3">
      {icon && (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blush text-brand" aria-hidden>
          <Building2 className="size-4" />
        </span>
      )}
      <span className="min-w-0 text-sm">
        <span className="block truncate font-bold">{name}</span>
        <span className="block truncate text-muted-2">{line}</span>
      </span>
    </span>
    {right}
  </li>
);

/**
 * Places owners asked the signed-in person to look after: the invites waiting for their answer
 * (sent to the email they sign in with), the places they manage now, and the ones on hold because
 * the owner's plan lapsed. `links` off where the dashboard isn't open yet (the sign-in gate).
 */
export function CaretakingPanel({ links = true }: { links?: boolean }) {
  const { repo, caring, email } = useManage();
  const { busy, run } = useManageAction();
  const [invites, setInvites] = useState<CaretakerInvite[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);

  const load = useCallback(
    () =>
      repo.caretakerInvites().then(
        (all) => {
          setInvites(all);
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

  return (
    <>
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead title="Invites" icon={KeyRound} right={email ? <span className="max-w-[16rem] truncate text-xs text-muted-2">For {email}</span> : undefined} />
        {failed ? (
          <div className="px-5 py-4">
            <ErrorCallout>{failed}</ErrorCallout>
            <Button size="sm" variant="neutral" onClick={() => void load()}>Try again</Button>
          </div>
        ) : invites === null ? (
          <p className="px-5 py-4 text-sm text-muted-2" aria-busy>Looking for invites…</p>
        ) : invites.length === 0 ? (
          <p className="max-w-[65ch] px-5 py-4 text-sm text-muted-2">
            No invites{email ? ` for ${email}` : ""}. Ask the owner to invite the email you signed in with: they add it under Caretakers on their property.
          </p>
        ) : (
          <ul className="divide-y divide-ink/[0.07]">
            {invites.map((i) => (
              <Place
                key={i.buildingId}
                icon
                name={i.name || "A property"}
                line={[i.area, forOwner(i.ownerName)].filter(Boolean).join(" · ")}
                right={<Button size="sm" loading={accepting === i.buildingId} disabled={busy} onClick={() => void accept(i)}>Accept</Button>}
              />
            ))}
          </ul>
        )}
      </section>

      {working.length > 0 && (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="Places you look after" icon={Building2} />
          <ul className="divide-y divide-ink/[0.07]">
            {working.map((b) => (
              <Place
                key={b.id}
                name={links ? <Link href={`/manage/properties/${b.id}`} className="text-ink">{b.name}</Link> : b.name}
                line={[b.location.locality, forOwner(b.ownerName)].filter(Boolean).join(" · ")}
                right={<Pill tone="green">Has access</Pill>}
              />
            ))}
          </ul>
        </section>
      )}

      {paused.length > 0 && (
        <section className="admin-card mb-4 rounded-2xl">
          <CardHead title="Paused" icon={Building2} />
          <p className="max-w-[65ch] px-5 pt-4 text-sm text-muted-2">The owner’s Multi-user plan isn’t active, so you can’t manage these places for now. They open again by themselves when it is.</p>
          <ul className="divide-y divide-ink/[0.07]">
            {paused.map((b) => (
              <Place key={b.id} name={b.name} line={[b.location.locality, forOwner(b.ownerName)].filter(Boolean).join(" · ")} right={<Pill>Paused</Pill>} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
