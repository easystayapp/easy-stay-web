"use client";

import { ArrowLeft, Download, FileDown, Printer, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CardHead, EmptyState, Field, field } from "@/components/admin/ui";
import { AccountScreen, LoadNote, useLoaded } from "@/components/manage/account";
import { OwnerOnly } from "@/components/manage/caretaking";
import { useManage } from "@/components/manage/manage-context";
import { HEADLINE_MAX, PHONE_MAX, POSTER_SIZE_MM, type Measure, type PosterSpec, posterChips, posterHeadlines, posterSvg } from "@/components/manage/poster-art";
import { canvasMeasure, downloadPdf, downloadPng, embeddedFontCss, loadPosterFont, printPoster, siteFontFamily } from "@/components/manage/poster-export";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/api";
import { absoluteUrl } from "@/lib/seo";
import type { OwnerListing } from "@/types/api";

export default function ListingPoster() {
  const { id } = useParams<{ id: string }>();
  const { isOwner } = useManage();
  return (
    <AccountScreen title="Print a poster" description="An A4 poster for your gate or notice board. Its QR code opens this listing.">
      <Link href="/manage/listings" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold">
        <ArrowLeft className="size-4" aria-hidden /> My listings
      </Link>
      {isOwner ? <Body id={id} /> : <OwnerOnly title="Listings are the owner’s">Only the owner of a listing can print its poster.</OwnerOnly>}
    </AccountScreen>
  );
}

function Body({ id }: { id: string }) {
  const listings = useLoaded(api.myListings);
  if (!listings.data) return <LoadNote loaded={listings} what="your listing" />;
  const l = listings.data.items.find((x) => x.id === id);
  if (!l) return <EmptyState title="Listing not found">It may have been deleted. Pick another one from My listings.</EmptyState>;
  return <Designer key={l.id} l={l} />;
}

type Font = { family: string; measure: Measure };
type Busy = "png" | "pdf" | null;
const CUSTOM = "custom";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "listing";

function Designer({ l }: { l: OwnerListing }) {
  const headlines = useMemo(() => posterHeadlines(l), [l]);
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

  const spec: PosterSpec = useMemo(
    () => ({
      headline: (choice === CUSTOM ? custom.trim() : choice) || headlines[0],
      title: l.title,
      place: [l.locality, l.city].filter(Boolean).join(", "),
      rent: showRent ? l.rent : null,
      rentFrom: l.type === "pg",
      chips: posterChips(l),
      url: absoluteUrl(`/properties/${l.id}`),
      phone,
      tabs,
      inkSaver,
    }),
    [choice, custom, headlines, l, showRent, phone, tabs, inkSaver],
  );
  const preview = useMemo(() => (font ? posterSvg(spec, font.measure, font.family) : null), [font, spec]);

  const filename = `easystay-poster-${slug(l.title)}`;
  const withFont = async (f: Font) => posterSvg(spec, f.measure, f.family, await embeddedFontCss(f.family));
  const run = async (what: "print" | "png" | "pdf") => {
    if (!font) return;
    setError(null);
    if (what !== "print") setBusy(what);
    try {
      const svg = await withFont(font);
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
        <div className="space-y-5 p-4 sm:p-5">
          {!live && (
            <p className="flex gap-2 rounded-xl bg-warn-bg px-3 py-2.5 text-sm text-warn">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {l.adminBlockReason ? "EasyStay has blocked this listing" : "This listing isn’t live"}, so its QR code opens a page seekers can’t use yet.
                {!l.adminBlockReason && " Publish or resume it before you put the poster up."}
              </span>
            </p>
          )}

          <fieldset>
            <legend className="mb-1.5 block text-xs font-bold text-ink">Headline</legend>
            <div className="flex flex-wrap gap-1.5">
              {[...headlines, CUSTOM].map((h) => {
                const on = choice === h;
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setChoice(h)}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
                      on ? "bg-brand text-white" : "border-[1.5px] border-border bg-white text-muted-2 hover:border-blush-line hover:text-brand-dark"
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

          <div className="space-y-3 text-sm">
            <label className="flex gap-2.5">
              <input type="checkbox" className={check} checked={showRent} onChange={(e) => setShowRent(e.target.checked)} />
              <span>
                <span className="block font-bold">Show the rent</span>
                <span className="block text-muted-2">{l.type === "pg" ? "As “from” this listing’s rent" : "This listing’s rent"}, a month.</span>
              </span>
            </label>
            <label className="flex gap-2.5">
              <input type="checkbox" className={check} checked={tabs} onChange={(e) => setTabs(e.target.checked)} />
              <span>
                <span className="block font-bold">Tear-off slips</span>
                <span className="block text-muted-2">Seven slips along the bottom, each with a small QR code, for passers-by to take.</span>
              </span>
            </label>
            <label className="flex gap-2.5">
              <input type="checkbox" className={check} checked={inkSaver} onChange={(e) => setInkSaver(e.target.checked)} />
              <span>
                <span className="block font-bold">Save ink</span>
                <span className="block text-muted-2">Outline the headline instead of filling it with colour.</span>
              </span>
            </label>
          </div>

          <div className="space-y-2 border-t border-ink/[0.07] pt-4">
            <Button block disabled={!font} onClick={() => void run("print")}>
              <Printer aria-hidden /> Print
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="neutral" size="sm" disabled={!font || busy !== null} loading={busy === "pdf"} onClick={() => void run("pdf")}>
                <FileDown aria-hidden /> Download PDF
              </Button>
              <Button variant="neutral" size="sm" disabled={!font || busy !== null} loading={busy === "png"} onClick={() => void run("png")}>
                <Download aria-hidden /> Download image
              </Button>
            </div>
            <p className="text-xs text-muted-2">A4. Print it in colour or black and white; the image is handy for WhatsApp or a print shop.</p>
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
