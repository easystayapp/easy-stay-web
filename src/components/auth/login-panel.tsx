"use client";

import Image from "next/image";
import Link from "@/components/ui/link";
import { useState, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ErrorNote } from "@/components/ui/primitives";
import { api, errorMessage } from "@/lib/client/api";
import { APPLE_SIGN_IN_ENABLED } from "@/lib/client/firebase-auth";
import { inAppBrowser, iosHomeScreenApp } from "@/lib/client/in-app-browser";
import type { LoginCopy } from "./login-dialog";

/** The user agent never changes while the page is open. */
const noSubscription = () => () => {};

export function GoogleMark() {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 48 48">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Apple's logo, white on the black button (Apple's sign-in button guidelines). */
function AppleMark() {
  return (
    <svg aria-hidden viewBox="0 0 384 512" className="size-[18px]" fill="currentColor">
      <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" />
    </svg>
  );
}

/** The ways to sign in that exist, in words, for "log in to continue" prompts. */
export const SIGN_IN_WITH = APPLE_SIGN_IN_ENABLED ? "Sign in with Google or Apple." : "Sign in with Google.";

/** Google or Apple sign-in, then a name prompt if the account has no name yet. */
export function LoginPanel({
  copy,
  step,
  onStep,
  onDone,
  inDialog,
}: {
  copy?: LoginCopy;
  inDialog?: boolean;
  step: "choose" | "name";
  onStep: (s: "choose" | "name") => void;
  onDone: () => void;
}) {
  const { configured, signInWithGoogle, signInWithApple, refreshMe } = useAuth();
  const [busy, setBusy] = useState<"google" | "apple" | "name" | false>(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  // Opened from Instagram, Facebook…: their built-in browser can't do Google sign-in (null on the server and in a real browser).
  const embedded = useSyncExternalStore(noSubscription, () => inAppBrowser(navigator.userAgent), () => null);
  const homeScreen = useSyncExternalStore(noSubscription, () => iosHomeScreenApp(navigator), () => false);
  const [copied, setCopied] = useState(false);
  const copyLink = () => void navigator.clipboard?.writeText(window.location.href).then(() => setCopied(true), () => {});

  // On its own page this is the page's title; in the dialog, the page behind has one.
  const Title = inDialog ? "h2" : "h1";

  const signIn = async (provider: "google" | "apple") => {
    setError(null);
    setBusy(provider);
    try {
      const me = await (provider === "apple" ? signInWithApple() : signInWithGoogle());
      if (me && !me.displayName) onStep("name");
      else onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy("name");
    try {
      await api.updateProfile({ displayName: name });
      await refreshMe();
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  if (step === "name") {
    return (
      <form onSubmit={saveName} className="flex flex-col gap-6 pt-2" noValidate>
        <div className="flex flex-col gap-2">
          <Title className="type-section">What should owners call you?</Title>
          <p className="text-sm text-muted-foreground">Only your first name is shown on ratings.</p>
        </div>
        <Field>
          <FieldLabel htmlFor="login-name">Your name</FieldLabel>
          <Input id="login-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
        </Field>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" size="lg" block loading={!!busy}>
          Continue
        </Button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Image src="/brand/logo-mark.png" alt="EasyStay" width={44} height={39} className="h-auto w-11" />
      <div className="flex flex-col gap-2">
        <Title aria-hidden={inDialog || undefined} className="type-section">
          {copy?.title ?? "Login to connect directly with the property owner"}
        </Title>
        <p className="text-base text-muted-foreground">{copy?.subtitle ?? "We'll bring you right back to this property."}</p>
      </div>

      {!configured ? (
        <ErrorNote>Sign-in isn&apos;t available right now. Please try again in a little while.</ErrorNote>
      ) : (
        <>
          {(embedded || homeScreen) && (
            <div role="note" className="rounded-xl border border-line-2 bg-secondary/60 p-4 text-sm">
              <p className="font-semibold">Open this page in {embedded ? "Chrome or Safari" : "Safari"} to sign in.</p>
              <p className="mt-1 text-muted-foreground">
                {embedded
                  ? `Google doesn't allow sign-in inside ${embedded === "this app" ? "an app" : embedded}'s built-in browser. Use the menu (⋮ or ···) and choose “Open in browser”, or copy the link.`
                  : "Google sign-in may not finish when EasyStay is opened from the home screen. Copy the link and paste it in Safari."}
              </p>
              <Button variant="neutral" size="sm" className="mt-2 border-line-2" onClick={copyLink}>
                {copied ? "Link copied" : "Copy link"}
              </Button>
            </div>
          )}
          <Button variant="neutral" size="lg" block onClick={() => signIn("google")} loading={busy === "google"} disabled={!!busy} className="border-line-2">
            {busy !== "google" && <GoogleMark />}
            Continue with Google
          </Button>
          {APPLE_SIGN_IN_ENABLED && (
            <Button
              size="lg"
              block
              onClick={() => signIn("apple")}
              loading={busy === "apple"}
              disabled={!!busy}
              className="bg-black text-white hover:bg-black/85 hover:text-white"
            >
              {busy !== "apple" && <AppleMark />}
              Continue with Apple
            </Button>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
        </>
      )}
      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        Browsing never needs an account. By continuing you agree to EasyStay&apos;s{" "}
        <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </div>
  );
}
