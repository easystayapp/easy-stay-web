import Image from "next/image";
import { NotFoundLinks } from "@/components/layout/not-found-links";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[440px] flex-col items-center justify-center gap-6 px-6 text-center">
      <div aria-hidden className="glass-light" />
      <Image src="/brand/logo-mark.png" alt="" width={72} height={64} className="h-auto w-[72px]" />
      <h1 className="type-title">This page isn&apos;t here</h1>
      <p className="text-base text-muted-foreground">The link may be old, or the listing may have been removed. There are other places to see.</p>
      <NotFoundLinks />
    </main>
  );
}
