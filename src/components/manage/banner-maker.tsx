"use client";

import { Download, FileDown, Printer, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Field, field } from "@/components/admin/ui";
import { BANNER_PRINT_MM, BANNER_SIZE_MM, HEADLINE_MAX, type Measure, PHONE_MAX, POSTER_SIZE_MM, type PosterChip, bannerSvg, posterSvg } from "@/components/manage/poster-art";
import { canvasMeasure, downloadPdf, downloadPng, embeddedFontCss, loadPosterFont, printPoster, siteFontFamily } from "@/components/manage/poster-export";
import { AMENITY_LABEL } from "@/components/manage/ui";
import { Button } from "@/components/ui/button";
import { SlideThumb } from "@/components/ui/slide-thumb";
import { errorMessage } from "@/lib/client/api";
import type { AmenityCode, Building } from "@/lib/manage/models";

/** What a property's banner says about it. */
export interface BannerSubject {
  title: string;
  place: string;
  /** The default first. */
  headlines: string[];
  chips: PosterChip[];
  /** Whether a room is online for a scan to open. */
  online: boolean;
}

const AMENITY_ICON: Record<AmenityCode, PosterChip["icon"]> = { WIFI: "wifi", AC: "ac", PARKING: "parking", ATTACHED_BATH: "bath" };

export function buildingBanner(b: Building, online: boolean): BannerSubject {
  const pg = b.kind === "PG";
  const who = { FEMALE: "women", MALE: "men", ANYONE: null }[b.gender];
  const chips: PosterChip[] = [];
  if (who || pg) chips.push({ icon: "people", label: who ? `${who[0].toUpperCase()}${who.slice(1)} only` : "Open to all" });
  if (b.food) chips.push({ icon: "food", label: "Food included" });
  for (const a of b.amenities) chips.push({ icon: AMENITY_ICON[a], label: AMENITY_LABEL[a] });
  return {
    title: b.name,
    place: [b.location.locality, b.location.city].filter(Boolean).join(", "),
    headlines: pg ? ["Rooms available", who ? `PG for ${who}` : "PG for everyone", "Beds available"] : ["Flats for rent", "Rooms available"],
    chips,
    online,
  };
}

const CUSTOM = "Your own";
const SHAPES = { wide: "Wide banner (6 × 3 ft)", a4: "A4 poster" } as const;
type Shape = keyof typeof SHAPES;
type Action = "print" | "png" | "pdf";
const DOING: Record<Action, string> = { print: "open the print page", png: "make the image", pdf: "make the PDF" };

const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "property";

/** One choice out of a few, as pills. */
function Pills({ legend, options, value, onChange }: { legend: string; options: [value: string, label: string][]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 block text-xs font-bold text-ink">{legend}</legend>
      <div className="relative flex flex-wrap gap-2">
        <SlideThumb className="thumb-brand z-[1]" />
        {options.map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => onChange(v)}
            className={`rounded-full border-[1.5px] px-4 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
              v === value ? "thumb-on-brand relative z-[2] border-transparent text-white" : "border-border bg-white text-muted-2 hover:border-blush-line hover:text-brand-dark"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Longest name and area that can be typed; the banner makes the letters smaller, then cuts what still doesn't fit. */
const LINE_MAX = 80;

/**
 * Makes a banner with the property's assigned QR code (`url`): the form, filled in from the
 * property, beside the banner as it will print. Nothing typed here is saved or changes the property.
 */
export function BannerMaker({ about, url }: { about: BannerSubject; url: string }) {
  const [title, setTitle] = useState(about.title);
  const [place, setPlace] = useState(about.place);
  const [shape, setShape] = useState<Shape>("wide");
  const [choice, setChoice] = useState(about.headlines[0]);
  const [custom, setCustom] = useState("");
  const [phone, setPhone] = useState("");
  const [font, setFont] = useState<{ family: string; measure: Measure } | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Text is measured in the site font, so wait for it.
  useEffect(() => {
    let live = true;
    const family = siteFontFamily();
    void loadPosterFont(family).then(() => live && setFont({ family, measure: canvasMeasure(family) }));
    void embeddedFontCss(family);
    return () => {
      live = false;
    };
  }, []);

  const draw = useMemo(() => {
    if (!font) return null;
    const headline = (choice === CUSTOM ? custom.trim() : choice) || about.headlines[0];
    const said = { headline, title: title.trim() || about.title, place: place.trim(), chips: about.chips, url, phone };
    return (css?: string) =>
      shape === "wide"
        ? bannerSvg(said, font.measure, font.family, css)
        : posterSvg({ ...said, website: "", rent: null, rentFrom: false, tabs: false, inkSaver: false, toLet: true }, font.measure, font.family, css);
  }, [font, shape, choice, custom, title, place, phone, about, url]);
  const preview = useMemo(() => draw?.() ?? null, [draw]);

  const run = async (what: Action) => {
    if (!font || !draw) return;
    setError(null);
    setBusy(what);
    try {
      const svg = draw(await embeddedFontCss(font.family));
      const name = `easystay-${shape === "wide" ? "banner" : "poster"}-${fileSlug(about.title)}`;
      const size = shape === "wide" ? BANNER_SIZE_MM : POSTER_SIZE_MM;
      if (what === "print") printPoster(svg, `EasyStay poster – ${about.title}`);
      else if (what === "png") await downloadPng(svg, size, `${name}.png`);
      else await downloadPdf(svg, size, `${name}.pdf`, shape === "wide" ? BANNER_PRINT_MM : size);
    } catch (e) {
      setError(`Couldn’t ${DOING[what]}: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  };
  const off = !draw || busy !== null;

  return (
    <div className="@container text-left">
      <div className="grid gap-6 @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @3xl:gap-8">
        <div className="space-y-4">
          <Pills legend="Size" options={Object.entries(SHAPES)} value={shape} onChange={(v) => setShape(v as Shape)} />
          <div>
            <Pills legend="Headline" options={[...about.headlines, CUSTOM].map((h) => [h, h])} value={choice} onChange={setChoice} />
            {choice === CUSTOM && (
              <input className={`${field} mt-2`} aria-label="Your own headline" placeholder="Rooms available from 1 Jan" maxLength={HEADLINE_MAX} value={custom} onChange={(e) => setCustom(e.target.value)} autoFocus />
            )}
          </div>
          <Field label="Property name">
            <input className={field} autoComplete="off" maxLength={LINE_MAX} placeholder={about.title} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Area and city" optional>
            <input className={field} autoComplete="off" maxLength={LINE_MAX} value={place} onChange={(e) => setPlace(e.target.value)} />
          </Field>
          <Field label="Phone number to print" optional hint="Anyone who sees the banner can read it. Leave it empty and people reach you through EasyStay.">
            <input className={field} type="tel" inputMode="tel" autoComplete="off" maxLength={PHONE_MAX} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>

        <div className="space-y-4">
          <div className={`mx-auto overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-ink/10 ${shape === "a4" ? "max-w-72" : ""}`}>
            {preview ? (
              // Built from escaped text only (see poster-art.ts); the same picture is downloaded.
              <div className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: preview }} />
            ) : (
              <div aria-busy className="aspect-[2/1] w-full animate-pulse bg-surface-2" />
            )}
          </div>
          {!about.online && (
            <p className="flex gap-2 rounded-xl bg-warn-bg px-3 py-3 text-sm text-warn">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              No room of this property is online, so people who scan the code see “No rooms available right now”. Put a room online before the banner goes up.
            </p>
          )}
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button className="flex-1" disabled={off} loading={busy === "pdf"} onClick={() => void run("pdf")}>
                <FileDown aria-hidden /> Download PDF
              </Button>
              <Button className="flex-1" variant="neutral" disabled={off} loading={busy === "png"} onClick={() => void run("png")}>
                <Download aria-hidden /> Download image
              </Button>
              {shape === "a4" && (
                <Button className="flex-1" variant="neutral" disabled={off} onClick={() => void run("print")}>
                  <Printer aria-hidden /> Print
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-2">{shape === "wide" ? "Give the PDF to a print shop: it is set to 6 × 3 ft. The image is handy for WhatsApp." : "Print it at home on A4, or share the image on WhatsApp."}</p>
            {error && <p role="alert" className="text-sm font-semibold text-brand-dark">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
