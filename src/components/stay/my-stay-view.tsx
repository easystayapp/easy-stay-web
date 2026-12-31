"use client";

import { Building2, KeyRound, LogIn } from "lucide-react";
import Link from "@/components/ui/link";
import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorNote } from "@/components/ui/primitives";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { cx } from "@/lib/client/cx";
import { formatRupees } from "@/lib/domain/format";
import type { StayRepo } from "@/lib/stay/repo";
import { IS_CARETAKER, type StayPreview, stayEnded, stayPending } from "@/lib/stay/stay";
import { Fact, InfoNote, Panel, dateLabel } from "./parts";
import { StayHome } from "./stay-home";
import { useStay } from "./stay-provider";
import { StayRent } from "./stay-rent";

export type StayTab = "stay" | "rent";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** The current time, refreshed each minute so "due", "overdue" and the reopen window stay right on a page left open. */
function useClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * My Stay and its Rent tab: for someone whose owner added them as a tenant. Not linked yet, it asks
 * for the owner's 6-digit invite code; linked, it shows the room, rent and payments, notices,
 * house info, food and complaints.
 */
export function MyStayView({ tab }: { tab: StayTab }) {
  const { ready, user, requireLogin } = useAuth();
  const { stay, loading, repo, caretaking, caretakingLoaded } = useStay();
  // A caretaker (of any place, also one paused for now) can't link a stay as a tenant; the Worker refuses it too.
  const caretaker = caretaking !== "none";
  const now = useClock();

  const title = tab === "rent" ? "Rent" : "My Stay";
  const subtitle = tab === "rent" ? "Pay rent and see every month" : stay ? (stayEnded(stay) ? "Your last stay" : "Your room, rent and everyday details") : "For tenants of a PG, room or flat";

  return (
    <div className="container-page py-6 md:py-10">
      <div className="mx-auto flex max-w-2xl flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-[26px] font-extrabold tracking-tight md:text-[30px]">{title}</h1>
          <span className="text-sm font-medium text-muted-foreground">{subtitle}</span>
        </div>

        {!ready || (user && (loading || !repo || !caretakingLoaded)) ? (
          <div className="flex flex-col gap-4" role="status" aria-label="Loading your stay">
            <div className="h-44 animate-pulse rounded-[20px] bg-surface" />
            <div className="h-24 animate-pulse rounded-[20px] bg-surface" />
            <div className="h-24 animate-pulse rounded-[20px] bg-surface" />
          </div>
        ) : !user || !repo ? (
          <Intro
            action={
              <Button onClick={() => void requireLogin({ title: "Log in to open My Stay", subtitle: "Use the account you’ll keep: your stay is linked to it." })}>
                <LogIn aria-hidden /> Log in
              </Button>
            }
          />
        ) : !stay ? (
          caretaker ? (
            <CaretakerNoStay />
          ) : tab === "rent" ? (
            <Panel tone="soft" className="flex flex-col items-start gap-3.5">
              <p className="text-sm leading-relaxed font-medium text-muted-2">Link your stay in My Stay with your owner’s invite code to pay rent and see your payments here.</p>
              <ButtonLink href="/my-stay" size="sm">
                Open My Stay
              </ButtonLink>
            </Panel>
          ) : (
            <LinkStay repo={repo} />
          )
        ) : (
          <>
            <nav aria-label="My Stay" className="grid grid-cols-2 gap-1 rounded-[14px] bg-surface p-1">
              {(
                [
                  ["stay", "/my-stay", "Stay"],
                  ["rent", "/my-stay/rent", "Rent"],
                ] as const
              ).map(([key, href, label]) => (
                <Link
                  key={key}
                  href={href}
                  aria-current={tab === key ? "page" : undefined}
                  className={cx(
                    "flex h-10 items-center justify-center rounded-[10px] text-[13px]",
                    tab === key ? "bg-white font-bold text-brand shadow-[0_1px_3px_rgba(0,0,0,0.08)] hover:text-brand" : "font-semibold text-muted-foreground hover:text-ink",
                  )}
                >
                  {label}
                </Link>
              ))}
            </nav>
            {tab === "rent" ? <StayRent stay={stay} repo={repo} now={now} /> : <StayHome stay={stay} repo={repo} uid={user.uid} now={now} />}
            {/* Moved out: moving into another place on EasyStay takes that owner's code, as in the app. */}
            {tab === "stay" && stayEnded(stay) && (caretaker ? <CaretakerNoStay /> : <LinkStay repo={repo} again />)}
          </>
        )}
      </div>
    </div>
  );
}

function Intro({ action, children, again = false }: { action?: React.ReactNode; children?: React.ReactNode; again?: boolean }) {
  return (
    <Panel tone="blush" className="flex flex-col gap-4">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-white text-brand">
        <KeyRound aria-hidden className="size-6" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-extrabold">{again ? "Moved into a new place?" : "Living in a PG or rented place?"}</h2>
        <p className="text-sm leading-relaxed text-muted-2">
          {again ? "Ask your new owner for their EasyStay invite code. Your last stay’s records stay with you." : "Ask your owner for your EasyStay invite code. Once linked, you see your room, rent and payments here."}
        </p>
      </div>
      {children}
      {action && <div>{action}</div>}
    </Panel>
  );
}

/** In place of the invite code, for someone who looks after a place for its owner. */
function CaretakerNoStay() {
  return (
    <Panel tone="soft" className="flex flex-col items-start gap-3.5">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-white text-brand">
        <Building2 aria-hidden className="size-6" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-extrabold">You’re a caretaker</h2>
        <p className="text-sm leading-relaxed text-muted-2">{IS_CARETAKER}</p>
      </div>
      <ButtonLink href="/manage" size="sm" variant="neutral">
        Manage properties
      </ButtonLink>
    </Panel>
  );
}

/** The owner's 6-digit code → "Is this your stay?" with the room and rent → the account is linked. */
function LinkStay({ repo, again = false }: { repo: StayRepo; again?: boolean }) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<StayPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Not an error: "Linked" when the stay has not shown up by itself, or a change kept on this device.
  const [note, setNote] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The form is swapped for the preview: take the focus along to its question.
  useEffect(() => {
    if (preview) heading.current?.focus();
  }, [preview]);

  const check = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError("The invite code has 6 digits. Ask your owner to share it again.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setPreview(await repo.checkInvite(code));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await repo.acceptInvite(preview.code);
      toast("Linked! Your stay is now in My Stay.");
      // The page fills in by itself: the Worker writes the link and the stay starts streaming. If
      // nothing changed on the account (the same stay linked again), say how to see it.
      setTimeout(() => {
        setBusy(false);
        setNote("Linked. If your stay doesn’t show yet, reload the page.");
      }, 8000);
    } catch (err) {
      if (stayPending(err)) setNote(err.message);
      else setError(errorText(err));
      setBusy(false);
    }
  };

  if (preview) {
    return (
      <Panel className="flex flex-col gap-4">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-extrabold outline-none">
          Is this your stay?
        </h2>
        <div className="flex flex-col gap-2 rounded-2xl bg-surface-2 p-4">
          <Fact label="Place" value={preview.area ? `${preview.placeName}, ${preview.area}` : preview.placeName} />
          {preview.spaceName && <Fact label="Room" value={preview.spaceName} />}
          <Fact label="Rent" value={`${formatRupees(preview.rent)} / month`} />
          {preview.deposit > 0 && <Fact label="Deposit" value={formatRupees(preview.deposit)} />}
          {preview.joinedAt > 0 && <Fact label="Joining date" value={dateLabel(preview.joinedAt)} />}
          {preview.ownerName && <Fact label="Owner" value={preview.ownerName} />}
        </div>
        <p className="text-xs leading-relaxed font-medium text-muted-foreground">Linking shows you this stay’s rent, payments and notices, and lets your owner see that you joined EasyStay. Your owner is told.</p>
        {error && <ErrorNote>{error}</ErrorNote>}
        {note && <InfoNote>{note}</InfoNote>}
        <div className="flex flex-col gap-2.5 sm:flex-row-reverse">
          <Button className="sm:flex-1" loading={busy} onClick={accept}>
            Yes, link my account
          </Button>
          <Button
            variant="neutral"
            className="sm:flex-1"
            disabled={busy}
            onClick={() => {
              setPreview(null);
              setError(null);
              setNote(null);
            }}
          >
            Not mine
          </Button>
        </div>
      </Panel>
    );
  }

  return (
    <Intro again={again}>
      <form onSubmit={check} className="flex flex-col gap-3" noValidate>
        <label htmlFor="invite-code" className="text-sm font-bold">
          Invite code
        </label>
        <Input
          id="invite-code"
          inputMode="numeric"
          // Not "one-time-code": that makes iOS offer codes from text messages, and this one is the owner's.
          autoComplete="off"
          placeholder="6 digits"
          maxLength={6}
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
            setError(null);
          }}
          className="h-14 text-center text-2xl font-extrabold tracking-[0.4em] placeholder:text-base placeholder:font-semibold placeholder:tracking-normal"
        />
        {error && <ErrorNote className="bg-white">{error}</ErrorNote>}
        <Button type="submit" loading={busy} disabled={code.length !== 6}>
          Check code
        </Button>
        <p className="text-xs leading-relaxed font-medium text-muted-2">Your owner creates the code from their tenant list, and it works once. No code yet? Ask them to add you as a tenant on EasyStay.</p>
      </form>
    </Intro>
  );
}
