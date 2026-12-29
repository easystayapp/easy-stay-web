"use client";

import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { QR } from "@/components/admin/qr/parts";
import { stickerPages } from "@/components/admin/qr/qr-sheet";
import { EmptyState, ErrorCallout, ListSkeleton, Note, PageHeader, Panel, useAction, useAdminGet } from "@/components/admin/ui";
import { embeddedFontCss, loadPosterFont, printPages, siteFontFamily } from "@/components/manage/poster-export";
import { Button } from "@/components/ui/button";
import type { QrDetail, QrList, QrRow } from "@/types/api";

export default function Page() {
  return (
    <>
      <PageHeader title="Print QR codes" description="Twelve to an A4 page. Cut along the dashed lines." />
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

function Sheets({ rows, single }: { rows: QrRow[]; single: boolean }) {
  const act = useAction();
  const [all, setAll] = useState(false);
  const [family, setFamily] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const f = siteFontFamily();
    void loadPosterFont(f).then(() => live && setFamily(f));
    return () => {
      live = false;
    };
  }, []);
  const used = rows.filter((r) => r.target).length;
  // A second print of a code that is already up would open that property from another gate.
  const chosen = single || all ? rows : rows.filter((r) => !r.target);
  const pages = family ? stickerPages(chosen, family) : [];
  const print = () =>
    act.run(async () => {
      if (family) printPages(stickerPages(chosen, family, await embeddedFontCss(family)), "EasyStay QR codes");
    }, "Sent to the print window.");
  return (
    <>
      <Panel>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Button size="sm" disabled={!family || chosen.length === 0} loading={act.busy} onClick={() => void print()}>
            <Printer aria-hidden /> Print {chosen.length} {chosen.length === 1 ? "code" : "codes"}
          </Button>
          {!single && used > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={all} onChange={(e) => setAll(e.target.checked)} />
              Include the {used} already assigned
            </label>
          )}
          <span className="text-sm text-muted-2">To save a PDF, choose “Save as PDF” in the print window.</span>
        </div>
        <Note error={act.error} />
      </Panel>
      {chosen.length === 0 && <EmptyState title="Every code in this set is assigned">Tick the box above to print them again.</EmptyState>}
      <div className="grid gap-4 md:grid-cols-2">
        {pages.map((svg, i) => (
          // Drawn from our own codes only; the same pages are printed.
          <div key={i} className="bg-white shadow-sm ring-1 ring-ink/[0.06] [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        ))}
      </div>
    </>
  );
}
