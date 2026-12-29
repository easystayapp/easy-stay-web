"use client";

import { Clock, KeyRound, LogIn, ShieldAlert, WifiOff } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SIGN_IN_WITH } from "@/components/auth/login-panel";
import { useAuth } from "@/hooks/use-auth";
import { useOwnerApprovalWatch } from "@/hooks/use-owner-approval";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { PageSpinner } from "@/components/ui/page-spinner";
import type { Me } from "@/types/api";

/**
 * Signed in, but the profile didn't load (no connection, or the server failed). Says so and
 * retries, instead of the page's skeleton staying up for ever.
 */
export function ProfileLoadError() {
  const { refreshMe } = useAuth();
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    try {
      await refreshMe();
    } finally {
      setRetrying(false);
    }
  };
  return (
    <div className="container-page py-12">
      <EmptyState
        icon={<WifiOff className="size-7" />}
        title="We couldn't load your account"
        body="Check your connection and try again. You're still signed in."
        action={<Button size="sm" loading={retrying} onClick={retry}>Try again</Button>}
      />
    </div>
  );
}

/** Renders children for signed-in users; otherwise prompts login in place. */
export function RequireAuth({
  children,
  title = "Log in to continue",
  subtitle = `${SIGN_IN_WITH} Browsing never needs an account.`,
  fallback,
}: {
  children: (me: Me) => ReactNode;
  title?: string;
  subtitle?: string;
  /** Shown while the login state loads. Pass the page's skeleton so there's no spinner-then-skeleton flash. */
  fallback?: ReactNode;
}) {
  const { ready, user, me, meError, requireLogin } = useAuth();
  const asked = useRef(false);

  useEffect(() => {
    if (ready && !user && !asked.current) {
      asked.current = true;
      void requireLogin({ title, subtitle });
    }
  }, [ready, user, requireLogin, title, subtitle]);

  if (ready && user && !me && meError) return <ProfileLoadError />;
  if (!ready || (user && !me)) return <>{fallback ?? <PageSpinner />}</>;
  if (!user || !me) {
    return (
      <div className="container-page py-12">
        <EmptyState
          icon={<LogIn className="size-7" />}
          title={title}
          body={subtitle}
          action={<Button size="sm" onClick={() => requireLogin({ title, subtitle })}>Log in</Button>}
        />
      </div>
    );
  }
  return <>{children(me)}</>;
}

/** Signed in, approved by EasyStay and owner tools on. */
export function RequireOwner({ children, fallback }: { children: (me: Me) => ReactNode; fallback?: ReactNode }) {
  return (
    <RequireAuth title="Log in to manage your listings" subtitle="Owner tools live on your regular EasyStay account." fallback={fallback}>
      {(me) => (me.ownerToolsOn ? children(me) : <NotOwnerYet me={me} />)}
    </RequireAuth>
  );
}

export function NotOwnerYet({ me }: { me: Me }) {
  // Unlocks in place once EasyStay approves the account.
  useOwnerApprovalWatch(me.ownerStatus === "pending");
  const state = {
    pending: {
      icon: <Clock className="size-7" />,
      title: "Verification pending",
      body: "We'll call you and ask for proof of ownership on WhatsApp. Listing tools unlock here as soon as you're approved.",
      action: <ButtonLink href="/owner/setup" size="sm" variant="neutral">See or edit your details</ButtonLink>,
    },
    blocked: {
      icon: <ShieldAlert className="size-7" />,
      title: "Owner access is stopped",
      body: "EasyStay has stopped owner tools on this account. You can still browse and contact owners. If you think this is a mistake, reach us from Help & support.",
      action: <ButtonLink href="/help" size="sm" variant="neutral">Help &amp; support</ButtonLink>,
    },
    approved: {
      icon: <KeyRound className="size-7" />,
      title: "Owner tools are off",
      body: "Your account is verified. Turn owner tools back on to manage your listings.",
      action: <ButtonLink href="/owner/setup" size="sm">Turn on owner tools</ButtonLink>,
    },
    none: {
      icon: <KeyRound className="size-7" />,
      title: "Become an owner",
      body: "Tell us your name, mobile number and property address. We verify every owner before they can list.",
      action: <ButtonLink href="/owner/setup" size="sm">Get started</ButtonLink>,
    },
  }[me.ownerStatus];
  return (
    <div className="container-page py-12">
      <EmptyState icon={state.icon} title={state.title} body={state.body} action={state.action ?? undefined} />
    </div>
  );
}
