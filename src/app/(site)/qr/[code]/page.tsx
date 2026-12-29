import { MapPin, QrCode } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { PhotoSlider } from "@/components/property/photo-slider";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { qrPath } from "@/lib/domain/qr";
import { adminUrl } from "@/lib/seo";
import { getRepositories } from "@/lib/server/repositories";
import { type QrPlace, type QrScan, scanQrCode } from "@/lib/server/services/ops/qr-codes";

export const metadata: Metadata = { title: "QR code", robots: { index: false, follow: false } };

const COPY: Record<Exclude<QrScan["status"], "open" | "resting">, { title: string; body: string }> = {
  blank: { title: "This QR code isn’t set up yet", body: "It will open the property once EasyStay links it. Until then, find rooms nearby on EasyStay." },
  closed: { title: "Nothing to let here right now", body: "This property isn’t on EasyStay at the moment. See what else is free nearby." },
  unknown: { title: "This QR code doesn’t work", body: "It isn’t one of ours, or the link was typed wrong. You can still search for a room on EasyStay." },
};

/** The property behind the board while none of its rooms is online. */
function Resting({ p }: { p: QrPlace }) {
  return (
    <div className="container-page py-6 md:py-12">
      <article className="mx-auto max-w-2xl">
        <PhotoSlider photos={p.photos} alt={p.name} seed={p.id} priority className="aspect-[4/3] w-full rounded-[22px]" />
        <h1 className="mt-5 text-2xl font-extrabold tracking-tight">{p.name}</h1>
        {p.place && (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-2">
            <MapPin className="size-4 shrink-0 text-brand" aria-hidden /> {p.place}
          </p>
        )}
        <ul className="mt-4 flex flex-wrap gap-2 text-[13px] font-semibold">
          {p.facts.map((f) => <li key={f} className="rounded-full bg-surface px-3 py-1.5">{f}</li>)}
        </ul>
        <section className="mt-6 rounded-[22px] bg-surface p-5">
          <h2 className="font-extrabold">No rooms available right now</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Nothing at this property is listed at the moment. Scan the code again later, or see what else is free{p.city ? ` in ${p.city}` : ""}.</p>
          <ButtonLink href={p.city ? `/properties?${new URLSearchParams({ city: p.city })}` : "/properties"} size="sm" className="mt-4">Find another room</ButtonLink>
        </section>
      </article>
    </div>
  );
}

/** A scanned To-Let board: goes to its property's page, shows the property when no room is online, or says why it can't. */
export default async function QrPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  // Asked again on every scan: the same code opens something else once it is assigned.
  await connection();
  const scan = await scanQrCode(await getRepositories(), code);
  // Temporary, so no phone remembers where the code used to go.
  if (scan.status === "open") redirect(scan.path);
  if (scan.status === "resting") return <Resting p={scan.property} />;
  return (
    <div className="container-page py-12">
      <EmptyState icon={<QrCode className="size-7" />} {...COPY[scan.status]} action={<ButtonLink href="/properties" size="sm">Find a room</ButtonLink>} />
      {scan.status === "blank" && (
        <p className="mt-6 text-center text-sm text-muted-2">
          From the EasyStay team? <a href={adminUrl(qrPath(scan.code))} rel="nofollow" className="font-bold">Assign it to a property</a>
        </p>
      )}
    </div>
  );
}
