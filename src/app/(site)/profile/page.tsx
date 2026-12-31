"use client";

import { BellRing, Building2, ChevronLeft, ChevronRight, DoorOpen, Flag, Heart, KeyRound, LifeBuoy, Star, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { RequireAuth } from "@/components/auth/guards";
import { ToDashboard } from "@/components/auth/to-dashboard";
import { MyRatingsSection } from "@/components/profile/my-ratings-section";
import { SavedSection } from "@/components/profile/saved-section";
import { useStay } from "@/components/stay/stay-provider";
import { PROFILE_TABS, ProfileShell, dashboardProfileHref, tabHref, type ProfileTab } from "@/components/layout/profile-shell";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Avatar, ErrorNote } from "@/components/ui/primitives";
import { ProfileSkeleton } from "@/components/ui/profile-skeleton";
import { storeOwnerHint } from "@/lib/client/prefs";
import { api, errorMessage } from "@/lib/client/api";
import { siteRole, siteRoleLabel } from "@/lib/stay/caretaker";
import type { Me } from "@/types/api";
import { formatPhone } from "@/lib/domain/format";

function Row({ href, icon: Icon, label, hint, badge }: { href: string; icon: LucideIcon; label: string; hint?: string; badge?: number }) {
  return (
    <Link href={href} scroll={false} className="flex items-center gap-3.5 px-4 py-3.5 text-ink hover:bg-surface hover:text-ink">
      <Icon aria-hidden className="size-5 text-brand" />
      <span className="flex flex-1 flex-col">
        <span className="text-[15px] font-semibold">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
      {badge ? <span className="rounded-full bg-tag-bg px-2.5 py-0.5 text-xs font-extrabold text-tag-dark">{badge}</span> : null}
      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
    </Link>
  );
}

function PersonalDetails({ me }: { me: Me }) {
  const { refreshMe, signOut } = useAuth();
  // Someone living in a place as a tenant isn't asked to list a property or to look after one.
  const { stay, living: lives, caretaker, caretaking, caredPlaces, loading: stayLoading } = useStay();
  const living = lives || stayLoading;
  const role = siteRole({ ownerStatus: me.ownerStatus, ownerToolsOn: me.ownerToolsOn, caretaker: caretaking, living: lives });
  const places = `${caredPlaces} ${caredPlaces === 1 ? "place" : "places"} for ${caredPlaces === 1 ? "its owner" : "their owners"}`;
  const pausedWhy = caredPlaces === 1 ? "the owner’s Pro plan isn’t active" : "their owners’ Pro plans aren’t active";
  const roleText = {
    owner: "Your account is verified as an owner. You can also browse, save and contact owners.",
    pendingOwner: "We'll call you to verify. Meanwhile you can browse, save and contact owners.",
    caretaker:
      caretaking === "paused"
        ? `You look after ${places}. ${caredPlaces === 1 ? "It’s" : "They’re"} paused for now: ${pausedWhy}.`
        : `You look after ${places}. You can also browse, save and contact owners.`,
    tenant: `You live at ${stay?.placeName || "your stay"}. You can also browse, save and contact owners`,
    seeker: "You can browse, save and contact owners",
  }[role];
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(!me.displayName);
  const [name, setName] = useState(me.displayName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.updateProfile({ displayName: name });
      await refreshMe();
      setEditing(false);
      toast("Profile updated");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-[26px] font-extrabold tracking-tight md:text-[30px]">Profile</h1>

      <div className="flex flex-col gap-4 rounded-[22px] border border-line p-5">
        <div className="flex items-center gap-4">
          <Avatar name={me.displayName || "E"} size={56} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-lg font-extrabold">{me.displayName || "Add your name"}</span>
            <span className="text-sm text-muted-foreground">{me.phone ? formatPhone(me.phone) : me.email}</span>
            {me.phone && me.email && <span className="text-xs text-muted-foreground">{me.email}</span>}
          </div>
          {!editing && (
            <button type="button" onClick={() => setEditing(true)} className="text-sm font-bold text-brand hover:text-brand-dark">
              Edit
            </button>
          )}
        </div>
        {editing && (
          <form onSubmit={save} className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-end" noValidate>
            <Field className="flex-1">
              <FieldLabel htmlFor="profile-name">Your name</FieldLabel>
              <Input id="profile-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </Field>
            <Button type="submit" loading={busy}>Save</Button>
          </form>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>

      <div className={`flex flex-col gap-1 rounded-2xl px-4 py-3.5 ${role === "pendingOwner" ? "bg-warn-bg" : "bg-surface"}`}>
        <span className="flex flex-wrap items-center gap-2">
          <span className={`text-xs font-extrabold tracking-[0.06em] ${role === "pendingOwner" ? "text-warn" : "text-muted-2"}`}>{siteRoleLabel(role, caretaking)}</span>
          {role === "owner" && caretaking !== "none" && <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-ink">Also a caretaker</span>}
          {role === "caretaker" && me.ownerStatus === "pending" && <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[11px] font-bold text-warn">Owner verification pending</span>}
        </span>
        <span className="text-[13px] text-muted-2">{roleText}</span>
      </div>

      {me.ownerStatus !== "blocked" && !(living && me.ownerStatus !== "pending") && (
        <Link href="/owner/setup" className="flex items-center gap-4 rounded-[20px] border-[1.5px] border-blush-line bg-blush p-4 text-ink hover:text-ink">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-white text-brand">
            <KeyRound aria-hidden className="size-[22px]" />
          </span>
          <span className="flex flex-1 flex-col gap-0.5">
            <span className="text-base font-extrabold">
              {me.ownerStatus === "pending" ? "Verification pending" : me.ownerStatus === "approved" ? "Owner tools are off" : "Own a property?"}
            </span>
            <span className="text-[13px] text-muted-2">
              {me.ownerStatus === "pending"
                ? "See or edit the details you sent."
                : me.ownerStatus === "approved"
                  ? "Your account is verified. Turn owner tools back on to list."
                  : "Ask to list on this account. We verify every owner first, and you keep browsing as before."}
            </span>
          </span>
          <ChevronRight aria-hidden className="size-5 text-brand" />
        </Link>
      )}

      <div className="divide-y divide-line overflow-hidden rounded-[20px] border border-line">
        <Row
          href="/my-stay"
          icon={DoorOpen}
          label="My Stay"
          hint={
            lives
              ? "Your room, rent, payments and complaints"
              : caretaking !== "none"
                ? "As a caretaker, you can’t also link a stay as a tenant"
                : "Living in a PG or rented place? Link it with your owner's invite code"
          }
        />
        <Row href={tabHref("saved")} icon={Heart} label="Saved properties" badge={me.savedCount} />
        <Row href="/profile/alerts" icon={BellRing} label="New-place alerts" hint="Hear when a place is listed near you" />
        <Row href={tabHref("ratings")} icon={Star} label="My ratings" />
        <Row href="/profile/reports" icon={Flag} label="Reports & grievances" hint="Track what you've reported" />
        {caretaker ? (
          <Row href="/manage" icon={Building2} label="Manage properties" hint="Rooms, tenants and rent of the places you look after" />
        ) : caretaking === "paused" ? (
          <Row href="/manage" icon={Building2} label="Manage properties" hint={`Paused for now: ${pausedWhy}`} />
        ) : (
          !living && <Row href="/manage" icon={Building2} label="Caretaker of a place?" hint="Accept the owner's invite, then manage its rooms, tenants and rent" />
        )}
        <Row href="/help" icon={LifeBuoy} label="Help & support" />
      </div>

      <Button
        variant="outline"
        block
        className="md:hidden"
        onClick={async () => {
          await signOut();
          router.push("/welcome");
        }}
      >
        Log out
      </Button>
    </div>
  );
}

/** Remembers whether this account is an owner, so the next load's skeleton draws the right layout. */
function OwnerHint({ on }: { on: boolean }) {
  useEffect(() => storeOwnerHint(on), [on]);
  return null;
}

/**
 * 10 · Profile of someone finding a place; every section opens in place. An owner's profile
 * (23) lives in the Manage dashboard, so an owner who lands here is sent to the same part of it.
 */
function ProfileTabs() {
  const params = useSearchParams();
  const requested = params.get("tab") as ProfileTab | null; // or a tab that has moved to the dashboard
  return (
    <RequireAuth title="Log in to see your profile" fallback={<ProfileSkeleton tab={requested} />}>
      {(me) => {
        if (me.ownerToolsOn) {
          return (
            <>
              <OwnerHint on />
              <ToDashboard href={dashboardProfileHref(requested)} />
            </>
          );
        }
        const tab: ProfileTab = requested && PROFILE_TABS.includes(requested) ? requested : "details";
        return (
          <ProfileShell me={me} active={tab}>
            <OwnerHint on={false} />
            {tab !== "details" && (
              <Link href={tabHref("details")} scroll={false} className="mb-4 inline-flex items-center gap-1 text-sm font-bold md:hidden">
                <ChevronLeft aria-hidden className="size-4" /> Profile
              </Link>
            )}
            {tab === "details" && <PersonalDetails me={me} />}
            {tab === "saved" && <SavedSection embedded />}
            {tab === "ratings" && <MyRatingsSection />}
          </ProfileShell>
        );
      }}
    </RequireAuth>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <ProfileTabs />
    </Suspense>
  );
}
