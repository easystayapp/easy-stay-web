"use client"; // Error boundaries must be Client Components

import Image from "next/image";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";

/**
 * Shown in place of a page that failed to render (inside the root layout, so the site's styles
 * and providers are there). Never prints the error itself: it goes to the console for whoever
 * is looking, with the digest that matches the server's log.
 */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-[440px] flex-col items-center justify-center gap-6 px-6 py-12 text-center">
      <div aria-hidden className="glass-light" />
      <Image src="/brand/logo-mark.png" alt="" width={72} height={64} className="h-auto w-[72px]" />
      <h1 className="type-title">Something went wrong</h1>
      <p className="text-base text-muted-foreground">This page didn&apos;t load. It&apos;s us, not you. Try again in a moment.</p>
      <div className="flex w-full flex-col gap-2">
        {/* Fetches and renders the page again. */}
        <Button size="lg" block onClick={() => retry()}>
          Try again
        </Button>
        <ButtonLink href="/" size="lg" variant="outline" block>
          Back to EasyStay
        </ButtonLink>
      </div>
    </main>
  );
}
