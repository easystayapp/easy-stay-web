"use client";

import { X } from "lucide-react";
import Link from "@/components/ui/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { LoginPanel } from "@/components/auth/login-panel";
import { useAuth } from "@/hooks/use-auth";
import { safeInternalPath } from "@/lib/domain/safe-path";

function LoginView() {
  const router = useRouter();
  const params = useSearchParams();
  // Only a path on this site is accepted as the place to return to ("/\evil.com" and the like go home).
  const next = safeInternalPath(params.get("next"));
  const { ready, user, me } = useAuth();
  const [step, setStep] = useState<"choose" | "name">("choose");

  useEffect(() => {
    if (ready && user && me?.displayName && step !== "name") router.replace(next);
  }, [ready, user, me, next, router, step]);

  return (
    <main className="flex min-h-dvh items-end justify-center bg-ink/45 md:items-center md:bg-transparent md:p-6">
      <div aria-hidden className="glass-light max-md:hidden" />
      <div role="dialog" aria-modal="true" aria-label="Log in" className="relative w-full rounded-t-[28px] glass-float max-md:bg-white px-6 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] md:max-w-[460px] md:rounded-[28px] md:px-8 md:pt-8">
        <Link
          href={next}
          aria-label="Close"
          className="absolute top-5 right-5 flex size-10 items-center justify-center rounded-xl border-[1.5px] border-line text-ink hover:text-ink"
        >
          <X aria-hidden className="size-[18px]" />
        </Link>
        <LoginPanel
          // Already signed in without a name: signed in with the tab itself, or left before giving one.
          step={ready && user && me && !me.displayName ? "name" : step}
          onStep={setStep}
          onDone={() => router.replace(next)}
          copy={{
            title: next === "/" ? "Log in to EasyStay" : undefined,
            subtitle: next === "/" ? "Save places, contact owners and rate where you've stayed." : "You'll come right back to where you were.",
          }}
        />
      </div>
    </main>
  );
}

/** 07 · Login to contact · W4 */
export default function LoginPage() {
  return (
    <Suspense>
      <LoginView />
    </Suspense>
  );
}
