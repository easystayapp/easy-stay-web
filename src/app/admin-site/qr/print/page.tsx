"use client";

import { ArrowLeft, FileDown, Printer } from "lucide-react";
import Link from "@/components/ui/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { BLANK_HEADLINES, blankBanner } from "@/components/admin/qr/blank-banner";
import { QR } from "@/components/admin/qr/parts";
import { stickerPages } from "@/components/admin/qr/qr-sheet";
import { EmptyState, ErrorCallout, ListSkeleton, Note, PageHeader, Panel, Segmented, field, useAction, useAdminGet } from "@/components/admin/ui";
import { BANNER_PRINT_MM, BANNER_SIZE_MM, HEADLINE_MAX, type Measure, POSTER_SIZE_MM } from "@/components/manage/poster-art";
import { canvasMeasure, downloadPdfPages, embeddedFontCss, loadPosterFont, printPages, siteFontFamily } from "@/components/manage/poster-export";
import { Button } from "@/components/ui/button";
import type { QrDetail, QrList, QrRow } from "@/types/api";

export default function Page() {
  return (
    <>
      <PageHeader title="Print QR codes" description="As stickers, or on EasyStay’s own banners and posters." />
      <Link href={QR} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold">
        <ArrowLeft className="size-4" aria-hidden /> QR codes
      </Link>
      <Suspense>
        <Body />
      </Suspense>
    </>
  );
}

function Body() {
  const sp = useSearchParams();
  const batch = sp.get("batch");
  const code = sp.get("code");
  const set = useAdminGet<QrList>(batch ? `/qr?batch=${encodeURIComponent(batch)}` : null);
  const one = useAdminGet<QrDetail>(!batch && code ? `/qr/${encodeURIComponent(code)}` : null, { keepPrevious: false });
  const error = set.error ?? one.error;
  const rows = set.data?.items ?? (one.data ? [one.data] : null);
  if (error) return <ErrorCallout onRetry={() => void (batch ? set : one).reload()}>Couldn’t load the QR codes: {error}</ErrorCallout>;
  if (!batch && !code) return <EmptyState title="Nothing to print">Choose a set of codes from the QR codes page.</EmptyState>;
  if (!rows) return <ListSkeleton rows={2} />;
  if (rows.length === 0) return <EmptyState title="Nothing to print">This set has no codes.</EmptyState>;
  return <Sheets rows={rows} single={!batch} />;
}

const SHAPES = [["stickers", "Stickers"], ["wide", "Wide banners (6 × 3 ft)"], ["a4", "A4 posters"]] as const;
type Shape = (typeof SHAPES)[number][0];
const NOUN: Record<Shape, [one: string, many: string]> = { stickers: ["code", "codes"], wide: ["banner", "banners"], a4: ["poster", "posters"] };
const CUSTOM = "Your own";

function Sheets({ rows, single }: { rows: QrRow[]; single: boolean }) {
  const act = useAction();
  const [all, setAll] = useState(false);
  const [shape, setShape] = useState<Shape>("stickers");
  const [choice, setChoice] = useState(BLANK_HEADLINES[0]);
  const [custom, setCustom] = useState("");
  /** The page of the PDF being drawn. */
  const [drawing, setDrawing] = useState<number | null>(null);
  const [font, setFont] = useState<{ family: string; measure: Measure } | null>(null);
  useEffect(() => {
    let live = true;
    const family = siteFontFamily();
    void loadPosterFont(family).then(() => live && setFont({ family, measure: canvasMeasure(family) }));
    return () => {
      live = false;
    };
  }, []);
  const used = rows.filter((r) => r.target).length;
  // A second print of a code that is already up would open that property from another gate.
  const chosen = useMemo(() => (single || all ? rows : rows.filter((r) => !r.target)), [rows, single, all]);
  const headline = choice === CUSTOM ? custom : choice;
  const draw = useMemo(() => {
    if (!font) return null;
    return (css?: string) =>
      shape === "stickers" ? stickerPages(chosen, font.family, css) : chosen.map((r) => blankBanner(shape, r, headline, font.measure, font.family, css));
  }, [font, shape, chosen, headline]);
  const pages = useMemo(() => draw?.() ?? [], [draw]);
  const print = () =>
    act.run(async () => {
      if (font && draw) printPages(draw(await embeddedFontCss(font.family)), shape === "stickers" ? "EasyStay QR codes" : "EasyStay posters");
    }, "Sent to the print window.");
  const pdf = () =>
    act.run(async () => {
      if (!font || !draw) return;
      const wide = shape === "wide";
      const size = wide ? BANNER_SIZE_MM : POSTER_SIZE_MM;
      const name = `easystay-${NOUN[shape][1]}${chosen.length === 1 ? `-${chosen[0].code}` : ""}.pdf`;
      try {
        await downloadPdfPages(draw(await embeddedFontCss(font.family)), size, name, wide ? BANNER_PRINT_MM : size, setDrawing);
      } finally {
        setDrawing(null);
      }
    }, "PDF downloaded.");
  const count = `${chosen.length} ${NOUN[shape][chosen.length === 1 ? 0 : 1]}`;
  const off = !font || chosen.length === 0 || act.busy;
  return (
    <>
      <Panel>
        <div className="space-y-4">
          <Segmented label="What to print" options={SHAPES} value={shape} onChange={setShape} />
          {shape !== "stickers" && (
            <div className="max-w-2xl">
              <span className="mb-1 block text-xs font-bold text-ink">Headline</span>
              <Segmented label="Headline" options={[...BLANK_HEADLINES, CUSTOM].map((h) => [h, h] as const)} value={choice} onChange={setChoice} />
              {choice === CUSTOM && (
                <input className={`${field} mt-2`} aria-label="Your own headline" placeholder={BLANK_HEADLINES[0]} maxLength={HEADLINE_MAX} value={custom} onChange={(e) => setCustom(e.target.value)} autoFocus />
              )}
              <p className="mt-2 max-w-[65ch] text-sm text-muted-2">
                From EasyStay, with no property named. Each has its own QR code: scan it when you put it up, and assign it to that property. Until then a scan shows no property.
              </p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className="flex flex-wrap gap-2">
              {shape !== "stickers" && (
                <Button size="sm" disabled={off} loading={drawing !== null} onClick={() => void pdf()}>
                  <FileDown aria-hidden /> {drawing !== null && chosen.length > 1 ? `Making ${drawing} of ${chosen.length}` : `Download ${count} (PDF)`}
                </Button>
              )}
              {shape !== "wide" && (
                <Button size="sm" variant={shape === "stickers" ? "primary" : "neutral"} disabled={off} loading={act.busy && drawing === null} onClick={() => void print()}>
                  <Printer aria-hidden /> Print {count}
                </Button>
              )}
            </span>
            {!single && used > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={(e) => setAll(e.target.checked)} />
                Include the {used} already assigned
              </label>
            )}
            <span className="text-sm text-muted-2">
              {shape === "stickers" ? "Twelve to an A4 page: cut along the dashed lines. To save a PDF, choose “Save as PDF” in the print window." : shape === "wide" ? "One banner to a page, set to 6 × 3 ft for a print shop." : "One poster to an A4 page."}
            </span>
          </div>
        </div>
        <Note error={act.error} />
      </Panel>
      {chosen.length === 0 && <EmptyState title="Every code in this set is assigned">Tick the box above to print them again.</EmptyState>}
      <div className={`grid gap-4 ${shape === "a4" ? "sm:grid-cols-2 xl:grid-cols-3" : "md:grid-cols-2"}`}>
        {pages.map((svg, i) => (
          // Drawn from our own codes and an escaped headline; the same pages are printed.
          <div key={i} className="bg-white shadow-sm ring-1 ring-ink/[0.06] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        ))}
      </div>
    </>
  );
}
