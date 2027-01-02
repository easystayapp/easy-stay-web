"use client";

import { Download, FileDown, Printer, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CardHead, Field, field } from "@/components/admin/ui";
import { HEADLINE_MAX, PHONE_MAX, POSTER_SIZE_MM, type Measure, type PosterListing, type PosterSpec, posterChips, posterHeadlines, posterSvg } from "@/components/manage/poster-art";
import { canvasMeasure, downloadPdf, downloadPng, embeddedFontCss, loadPosterFont, printPoster, siteFontFamily } from "@/components/manage/poster-export";
import { Button } from "@/components/ui/button";
import { SlideThumb } from "@/components/ui/slide-thumb";
import { adminFetch } from "@/lib/client/admin-api";
import { errorMessage } from "@/lib/client/api";
import type { ListingStatus } from "@/lib/domain/types";
import { absoluteUrl } from "@/lib/seo";
import { listingPath } from "@/lib/domain/slug";
import type { QrLink } from "@/types/api";

type Font = { family: string; measure: Measure };
type Busy = "png" | "pdf" | null;
const CUSTOM = "custom";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "listing";

/** The listing a poster is drawn for: an owner's own, or one the team added. */
export type PosterSubject = PosterListing & { id: string; slug?: string | null; status: ListingStatus; adminBlockReason: string | null };

/**
 * Chooses what the A4 poster says, previews it, and prints or downloads it. `lead` puts one
 * headline first (the team's boards lead with "To Let"). For the team, in the
 * admin console: opening it gives the property a QR code if it has none.
 */
export function PosterDesigner({ l, lead }: { l: PosterSubject; lead?: string }) {
  const headlines = useMemo(() => {
    const all = posterHeadlines(l);
    return lead ? [lead, ...all.filter((h) => h.toLowerCase() !== lead.toLowerCase())] : all;
  }, [l, lead]);
  const [choice, setChoice] = useState(headlines[0]);
  const [custom, setCustom] = useState("");
  const [showRent, setShowRent] = useState(true);
  const [phone, setPhone] = useState("");
  const [tabs, setTabs] = useState(false);
  const [inkSaver, setInkSaver] = useState(false);
  const [font, setFont] = useState<Font | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  // Text is measured in the site font, so wait for it; the file is read once, ready for printing.
  useEffect(() => {
    let live = true;
    const family = siteFontFamily();
    void loadPosterFont(family).then(() => live && setFont({ family, measure: canvasMeasure(family) }));
    void embeddedFontCss(family);
    return () => {
      live = false;
    };
  }, []);

  // The property's own QR link, made the first time its poster is opened.
  const [qr, setQr] = useState<{ url: string } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    adminFetch<QrLink>("/field/qr", { method: "POST", body: { listingId: l.id } })
      .then((q) => live && setQr({ url: q.url })).catch((e) => live && setQr({ error: errorMessage(e) }));
    return () => {
      live = false;
    };
  }, [l.id, attempt]);
  const qrUrl = qr && "url" in qr ? qr.url : null;

  const spec: PosterSpec | null = useMemo(
    () => qrUrl === null ? null : ({
      headline: (choice === CUSTOM ? custom.trim() : choice) || headlines[0],
      title: l.title,
      place: [l.locality, l.city].filter(Boolean).join(", "),
      rent: showRent ? l.rent : null,
      rentFrom: l.type === "pg",
      chips: posterChips(l),
      url: qrUrl,
      website: absoluteUrl(listingPath(l)),
      phone,
      tabs,
      inkSaver,
    }),
    [qrUrl, choice, custom, headlines, l, showRent, phone, tabs, inkSaver],
  );
  const preview = useMemo(() => (font && spec ? posterSvg(spec, font.measure, font.family) : null), [font, spec]);

  const filename = `easystay-poster-${slug(l.title)}`;
  const ready = font !== null && spec !== null;
  const run = async (what: "print" | "png" | "pdf") => {
    if (!font || !spec) return;
    setError(null);
    if (what !== "print") setBusy(what);
    try {
      const svg = posterSvg(spec, font.measure, font.family, await embeddedFontCss(font.family));
      if (what === "print") printPoster(svg, `EasyStay poster – ${l.title}`);
      else if (what === "png") await downloadPng(svg, POSTER_SIZE_MM, `${filename}.png`);
      else await downloadPdf(svg, POSTER_SIZE_MM, `${filename}.pdf`);
    } catch (e) {
      setError(`Couldn’t make the ${what === "png" ? "image" : what === "pdf" ? "PDF" : "print page"}: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  };

  const live = l.status === "active" && !l.adminBlockReason;
  const check = "mt-0.5 size-4 shrink-0 accent-primary";

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <section className="admin-card rounded-2xl">
        <CardHead title="What it says" icon={Printer} />
        <div className="space-y-6 p-4 sm:p-6">
          {!live && (
            <p className="flex gap-2 rounded-xl bg-warn-bg px-3 py-3 text-sm text-warn">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {l.adminBlockReason ? "EasyStay has blocked this listing" : "This listing isn’t live"}, so its QR code opens a page seekers can’t use yet.
                {!l.adminBlockReason && " Publish or resume it before you put the poster up."}
              </span>
            </p>
          )}

          <fieldset>
            <legend className="mb-2 block text-xs font-bold text-ink">Headline</legend>
            <div className="relative flex flex-wrap gap-2">
              <SlideThumb className="thumb-brand z-[1]" />
              {[...headlines, CUSTOM].map((h) => {
                const on = choice === h;
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setChoice(h)}
                    className={`rounded-full border-[1.5px] px-4 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
                      on ? "thumb-on-brand relative z-[2] border-transparent text-white" : "border-border bg-white text-muted-2 hover:border-blush-line hover:text-brand-dark"
                    }`}
                  >
                    {h === CUSTOM ? "Your own" : h}
                  </button>
                );
              })}
            </div>
            {choice === CUSTOM && (
              <input
                className={`${field} mt-2`}
                aria-label="Your own headline"
                placeholder="Rooms available from 1 Jan"
                maxLength={HEADLINE_MAX}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                autoFocus
              />
            )}
          </fieldset>

          <Field label="Phone number to print" optional hint="Printed as you type it. Leave it empty and seekers reach you through EasyStay, where your number stays hidden until they sign in.">
            <input className={field} type="tel" inputMode="tel" autoComplete="off" maxLength={PHONE_MAX} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>

          <div className="space-y-4 text-sm">
            <label className="flex gap-2">
              <input type="checkbox" className={check} checked={showRent} onChange={(e) => setShowRent(e.target.checked)} />
              <span>
                <span className="block font-bold">Show the rent</span>
                <span className="block text-muted-2">{l.type === "pg" ? "As “from” this listing’s rent" : "This listing’s rent"}, a month.</span>
              </span>
            </label>
            <label className="flex gap-2">
              <input type="checkbox" className={check} checked={tabs} onChange={(e) => setTabs(e.target.checked)} />
              <span>
                <span className="block font-bold">Tear-off slips</span>
                <span className="block text-muted-2">Seven slips along the bottom, each with a small QR code, for passers-by to take.</span>
              </span>
            </label>
            <label className="flex gap-2">
              <input type="checkbox" className={check} checked={inkSaver} onChange={(e) => setInkSaver(e.target.checked)} />
              <span>
                <span className="block font-bold">Save ink</span>
                <span className="block text-muted-2">Outline the headline instead of filling it with colour.</span>
              </span>
            </label>
          </div>

          <div className="space-y-2 border-t border-ink/[0.07] pt-4">
            <Button block disabled={!ready} onClick={() => void run("print")}>
              <Printer aria-hidden /> Print
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="neutral" size="sm" disabled={!ready || busy !== null} loading={busy === "pdf"} onClick={() => void run("pdf")}>
                <FileDown aria-hidden /> Download PDF
              </Button>
              <Button variant="neutral" size="sm" disabled={!ready || busy !== null} loading={busy === "png"} onClick={() => void run("png")}>
                <Download aria-hidden /> Download image
              </Button>
            </div>
            <p className="text-xs text-muted-2">A4. Print it in colour or black and white; the image is handy for WhatsApp or a print shop.</p>
            {qrUrl && <p className="text-xs wrap-anywhere text-muted-2">Its QR code holds {qrUrl.replace(/^https?:\/\//, "")}, which opens the property’s website page.</p>}
            {qr && "error" in qr && (
              <p role="alert" className="text-sm font-semibold text-brand-dark">
                Couldn’t get the QR code: {qr.error}{" "}
                <button type="button" className="underline" onClick={() => { setQr(null); setAttempt((n) => n + 1); }}>Try again</button>
              </p>
            )}
            {error && <p role="alert" className="text-sm font-semibold text-brand-dark">{error}</p>}
          </div>
        </div>
      </section>

      <section aria-label="Poster preview" className="lg:sticky lg:top-4">
        <div className="mx-auto max-w-[34rem] rounded-sm bg-white shadow-[0_1px_2px_rgb(30_27_31/0.08),0_18px_40px_-18px_rgb(30_27_31/0.35)] ring-1 ring-ink/[0.06]">
          {preview ? (
            // Built from escaped text only (see posterSvg); the same picture is printed and downloaded.
            <div className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: preview }} />
          ) : (
            <div className="aspect-[210/297] w-full animate-pulse bg-surface-2" />
          )}
        </div>
      </section>
    </div>
  );
}
