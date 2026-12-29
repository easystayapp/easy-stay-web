"use client";

import { CheckCircle2, KeyRound, LinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageSpinner } from "@/components/ui/page-spinner";
import { EmptyState, ErrorNote } from "@/components/ui/primitives";
import { PropertyImage } from "@/components/ui/property-image";
import { SIGN_IN_WITH } from "@/components/auth/login-panel";
import { useAuth } from "@/hooks/use-auth";
import { api, errorMessage } from "@/lib/client/api";
import { formatDate } from "@/lib/domain/format";
import type { ClaimPreview } from "@/types/api";

const CLOSED: Record<Exclude<ClaimPreview["status"], "open">, { title: string; body: string }> = {
  invalid: { title: "This link doesn’t work", body: "It may have been replaced by a newer one. Ask the EasyStay team to send you a new link." },
  used: { title: "This link was already used", body: "The listings are in the account that used it. Log in with that account and open Manage." },
  expired: { title: "This link has expired", body: "Ask the EasyStay team to send you a new link. It takes them a moment." },
};

const LOGIN_COPY = { title: "Log in to take over your listings", subtitle: `${SIGN_IN_WITH} This becomes your owner account.` };

/**
 * The owner's side of a claim link: what it hands over, then, once signed in, the mobile number
 * to confirm. The listings move to the account that is signed in here.
 */
export function ClaimView({ token }: { token: string }) {
  const { ready, user, requireLogin, refreshMe } = useAuth();
  const [preview, setPreview] = useState<ClaimPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .claimPreview(token)
      .then((p) => !cancelled && setPreview(p))
      .catch((e) => !cancelled && setLoadError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (moved !== null) {
    return (
      <div className="container-page py-12">
        <EmptyState
          icon={<CheckCircle2 className="size-7" />}
          title="Your listings are in your account"
          body={`${moved} ${moved === 1 ? "listing is" : "listings are"} now yours to edit, pause and repost. Seekers keep seeing them as before.`}
          action={<ButtonLink href="/manage/listings" size="sm">Open my listings</ButtonLink>}
        />
      </div>
    );
  }
  if (loadError) return <div className="container-page py-10"><ErrorNote>{loadError}</ErrorNote></div>;
  if (!preview) return <PageSpinner />;
  // A link that no longer works says so at once, whoever is looking.
  if (preview.status !== "open") {
    const c = CLOSED[preview.status];
    return (
      <div className="container-page py-12">
        <EmptyState icon={<LinkIcon className="size-7" />} title={c.title} body={c.body} action={<ButtonLink href="/" size="sm" variant="outline">Go to EasyStay</ButtonLink>} />
      </div>
    );
  }

  if (!ready) return <PageSpinner />;

  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await api.claim(token, phone);
      await refreshMe();
      setMoved(done.listings);
    } catch (e) {
      setError(errorMessage(e));
      // A wrong number may have ended the link: show what it is now.
      api.claimPreview(token).then(setPreview).catch(() => {});
    } finally {
      setBusy(false);
    }
  };
  const n = preview.listings.length;

  return (
    <div className="container-page flex max-w-xl flex-col gap-6 py-8 md:py-12">
      <header className="flex flex-col gap-2">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-blush text-brand"><KeyRound aria-hidden className="size-5" /></span>
        <h1 className="text-[26px] leading-tight font-extrabold tracking-tight">
          {preview.ownerName ? `${preview.ownerName}, take over your listings` : "Take over your listings"}
        </h1>
        <p className="text-[15px] text-muted-foreground">
          The EasyStay team listed {n === 1 ? "this place" : `these ${n} places`} for you. Take {n === 1 ? "it" : "them"} over to edit the details, change the rent, pause or repost, and see who viewed {n === 1 ? "it" : "them"}. Nothing has to be entered again.
        </p>
      </header>

      <ul className="flex flex-col divide-y divide-line-3 rounded-[20px] border border-line bg-white">
        {preview.listings.map((l) => (
          <li key={l.id} className="flex items-center gap-3 p-3.5">
            <PropertyImage src={l.coverUrl} alt="" seed={l.id} className="size-14 shrink-0 rounded-xl" iconSize={20} />
            <span className="flex min-w-0 flex-col leading-snug">
              <span className="truncate text-[15px] font-bold">{l.title}</span>
              <span className="truncate text-[13px] text-muted-foreground">{l.locality}, {l.city}</span>
            </span>
          </li>
        ))}
      </ul>

      {!user ? (
        <div className="flex flex-col gap-3">
          <Button size="lg" block onClick={() => void requireLogin(LOGIN_COPY)}>Log in to continue</Button>
          <p className="text-center text-[13px] text-muted-foreground">New to EasyStay? Logging in creates your account.</p>
        </div>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void claim();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="claim-phone">Confirm your mobile number</Label>
            <Input id="claim-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={error ? true : undefined} />
            <p className="text-[13px] text-muted-foreground">
              The number seekers call for {n === 1 ? "this listing" : "these listings"}{preview.phoneHint ? `, ending in ${preview.phoneHint}` : ""}. It shows us the link reached the right person.
            </p>
          </div>
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button type="submit" size="lg" block loading={busy} disabled={!phone.trim()}>
            Take over {n === 1 ? "my listing" : `my ${n} listings`}
          </Button>
          <p className="text-center text-[13px] text-muted-foreground">
            They move to the account you are logged in with{user.email ? ` (${user.email})` : ""}.
            {preview.expiresAt ? ` This link works until ${formatDate(new Date(preview.expiresAt))}.` : ""}
          </p>
        </form>
      )}
    </div>
  );
}
