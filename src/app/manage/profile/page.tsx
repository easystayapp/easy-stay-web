"use client";

import { Building2, KeyRound, LifeBuoy, LogOut, Megaphone, Pencil, Settings, UserRound } from "lucide-react";
import { useState } from "react";
import { CardHead, Field, Pill, field } from "@/components/admin/ui";
import { AccountScreen, LinkRow, ProfileTabs } from "@/components/manage/account";
import { useManage, useManageAction } from "@/components/manage/manage-context";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { api } from "@/lib/client/api";
import { formatPhone } from "@/lib/domain/format";
import type { Me } from "@/types/api";

/** For someone who isn't an owner (a caretaker) but asked to become one. */
const BECOME_OWNER = {
  pending: { label: "Owner verification pending", hint: "See or edit the details you sent" },
} as const;

export default function Profile() {
  const { me } = useAuth();
  return (
    <AccountScreen title="Profile" description="Your name, how you sign in, and everything on your EasyStay account.">
      <ProfileTabs />
      {me && <Details me={me} />}
    </AccountScreen>
  );
}

function Details({ me }: { me: Me }) {
  const { refreshMe, signOut } = useAuth();
  const { isOwner, caring } = useManage();
  const { busy, run } = useManageAction();
  const [editing, setEditing] = useState(!me.displayName);
  const [name, setName] = useState(me.displayName);
  const looksAfter = caring?.working.length ?? 0;
  // Places on hold (the owner's plan lapsed) still make them a caretaker.
  const paused = caring?.paused.length ?? 0;
  const listed = looksAfter + paused;

  const save = async () => {
    const ok = await run(async () => {
      await api.updateProfile({ displayName: name });
      await refreshMe();
    }, "Profile updated.");
    if (ok) setEditing(false);
  };

  return (
    <div className="max-w-3xl">
      <section className="admin-card mb-4 rounded-2xl">
        <CardHead
          title="Your details"
          icon={UserRound}
          right={
            <span className="flex flex-wrap items-center justify-end gap-2">
              <Pill tone={isOwner ? "green" : looksAfter > 0 ? "blue" : "gray"}>{isOwner ? "Owner" : looksAfter > 0 ? "Caretaker" : listed > 0 ? "Caretaker · paused" : "Seeker"}</Pill>
              {isOwner && listed > 0 && <Pill tone="blue">Also a caretaker</Pill>}
            </span>
          }
        />
        <div className="flex items-start gap-4 px-6 py-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand text-xl font-bold text-white" aria-hidden>
            {(me.displayName || me.email || "E").charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2">
              <span className="min-w-0 truncate text-lg font-bold">{me.displayName || "Add your name"}</span>
              {!editing && (
                <Button size="icon-sm" variant="ghost" aria-label="Edit your name" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden />
                </Button>
              )}
            </p>
            <p className="text-sm text-muted-2">
              {isOwner
                ? looksAfter > 0
                  ? `You list and manage your own properties, and look after ${looksAfter} more for ${looksAfter === 1 ? "its owner" : "their owners"}.`
                  : "You can list and manage properties, and still browse."
                : looksAfter > 0
                  ? `You look after ${looksAfter} ${looksAfter === 1 ? "place" : "places"} for ${looksAfter === 1 ? "its owner" : "their owners"}.`
                  : listed > 0
                    ? listed === 1
                      ? "You look after 1 place for its owner. It’s paused for now: the owner’s Pro plan isn’t active."
                      : `You look after ${listed} places for their owners. They’re paused for now: their owners’ Pro plans aren’t active.`
                    : "You can browse, save and contact owners."}
            </p>
          </div>
        </div>
        {editing && (
          <form
            className="flex flex-wrap items-end gap-4 border-t border-ink/[0.07] px-6 py-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Field label="Your name" hint="Tenants and seekers see this name." className="min-w-[14rem] flex-1">
              <input className={field} value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
            </Field>
            <span className="flex gap-2 pb-6">
              {me.displayName && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setName(me.displayName);
                    setEditing(false);
                  }}
                >
                  Cancel
                </Button>
              )}
              <Button type="submit" size="sm" loading={busy} disabled={!name.trim()}>Save</Button>
            </span>
          </form>
        )}
        <dl className="grid gap-x-8 gap-y-4 border-t border-ink/[0.07] px-6 py-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-2">Mobile number</dt>
            <dd className="font-semibold">{me.phone ? formatPhone(me.phone) : "Not added"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-2">Email</dt>
            <dd className="truncate font-semibold">{me.email ?? "Not added"}</dd>
          </div>
          <p className="text-xs text-muted-2 sm:col-span-2">You sign in with these, so they can’t be changed here.</p>
        </dl>
      </section>

      <section className="admin-card mb-4 rounded-2xl">
        <ul className="divide-y divide-ink/[0.07]">
          {/* The site's header links here instead of listing these itself. */}
          {isOwner && <LinkRow href="/manage/listings" icon={Megaphone} label="My listings" hint="Edit, pause or repost what you have listed" />}
          {(isOwner || looksAfter > 0) && <LinkRow href="/manage" icon={Building2} label="Manage properties" hint="Rooms, tenants and rent" />}
          {/* A caretaker's dashboard offers no way to add a property; a request they already sent still shows. */}
          {!isOwner && me.ownerStatus === "pending" && <LinkRow href="/owner/setup" icon={KeyRound} {...BECOME_OWNER.pending} />}
          {isOwner && <LinkRow href="/manage/settings" icon={Settings} label="Owner settings" hint="How seekers contact you, and what EasyStay tells you about" />}
          <LinkRow href="/help" icon={LifeBuoy} label="Help & support" hint="Answers, and how to reach us" />
        </ul>
      </section>

      <section className="admin-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4">
        <span className="min-w-0 text-sm">
          <span className="block text-xs text-muted-2">Signed in as</span>
          <span className="block truncate font-semibold">{me.email ?? (me.phone ? formatPhone(me.phone) : me.displayName)}</span>
        </span>
        <Button size="sm" variant="neutral" onClick={() => void signOut()}>
          <LogOut aria-hidden /> Log out
        </Button>
      </section>
    </div>
  );
}
