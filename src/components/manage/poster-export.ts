/**
 * Getting the poster out of the browser: measuring its text, printing it, and saving it as a PNG
 * or a PDF. The SVG it is drawn as travels with its own copy of the site's font, so a print
 * window or an image (which cannot see the page's fonts) sets it exactly as the preview does.
 */
import type { Measure } from "./poster-art";

const FALLBACK_FAMILY = "'Plus Jakarta Sans', Arial, sans-serif";

/** The font stack the site sets its text in (next/font names it), with plain fallbacks. */
export function siteFontFamily(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--font-jakarta").trim();
  return v ? `${v}, Arial, sans-serif` : FALLBACK_FAMILY;
}

/** The first family of a stack, unquoted: "'Plus Jakarta Sans', …" → Plus Jakarta Sans. */
const firstFamily = (stack: string) => stack.split(",")[0].trim().replace(/^["']|["']$/g, "");

/** Waits for the weights the poster uses, so measuring and drawing see the real font. */
export async function loadPosterFont(family: string): Promise<void> {
  const name = firstFamily(family);
  await Promise.allSettled([600, 700, 800].map((w) => document.fonts.load(`${w} 16px "${name}"`, "EasyStay ₹")));
}

/** Measures with the page's own font, through a canvas. */
export function canvasMeasure(family: string): Measure {
  const ctx = document.createElement("canvas").getContext("2d");
  const cache = new Map<string, number>();
  return (text, weight, size) => {
    if (!ctx) return text.length * size * 0.6;
    const key = `${weight}|${text}`;
    let em = cache.get(key);
    if (em === undefined) {
      // Measured once at 100px and scaled: widths grow in proportion to the size.
      ctx.font = `${weight} 100px ${family}`;
      em = ctx.measureText(text).width / 100;
      cache.set(key, em);
    }
    return em * size;
  };
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

let fontCss: Promise<string> | null = null;

/**
 * @font-face rules for the site font with the files inlined, read from the page's own stylesheets.
 * One rule per file, covering every weight it serves (the font is variable). Empty when they
 * cannot be read: the poster then falls back to Arial rather than failing.
 */
export function embeddedFontCss(family: string): Promise<string> {
  fontCss ??= (async () => {
    const name = firstFamily(family);
    const files = new Map<string, { weights: number[]; style: string; range: string }>();
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue; // another origin's stylesheet
      }
      for (const rule of Array.from(rules)) {
        if (!(rule instanceof CSSFontFaceRule)) continue;
        const s = rule.style;
        if (s.getPropertyValue("font-family").trim().replace(/^["']|["']$/g, "") !== name) continue;
        const src = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(s.getPropertyValue("src"))?.[1];
        if (!src) continue;
        const url = new URL(src, sheet.href ?? document.baseURI).href;
        const f = files.get(url) ?? { weights: [], style: s.getPropertyValue("font-style") || "normal", range: s.getPropertyValue("unicode-range") };
        const w = Number.parseInt(s.getPropertyValue("font-weight"), 10);
        if (Number.isFinite(w)) f.weights.push(w);
        files.set(url, f);
      }
    }
    const faces = await Promise.all(
      Array.from(files, async ([url, f]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return "";
          const data = await toDataUrl(await res.blob());
          const weight = f.weights.length ? `${Math.min(...f.weights)} ${Math.max(...f.weights)}` : "400 800";
          return `@font-face{font-family:"${name}";font-style:${f.style};font-weight:${weight};src:url(${data}) format("woff2");${f.range ? `unicode-range:${f.range};` : ""}}`;
        } catch {
          return "";
        }
      }),
    );
    return faces.join("");
  })();
  return fontCss;
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** A4 pages of their own, one per SVG: no margins, nothing of the dashboard. */
export function printDocument(svgs: string[], title: string): string {
  // The page a hair short of A4, so rounding never spills a blank second page.
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(title)}</title><style>
    @page { size: A4 portrait; margin: 0; }
    html, body { margin: 0; padding: 0; }
    body { width: 210mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .page { height: 296.5mm; overflow: hidden; break-inside: avoid; }
    .page + .page { break-before: page; }
    .page > svg { display: block; width: 210mm; height: 296.5mm; }
  </style></head><body>${svgs.map((svg) => `<div class="page">${svg}</div>`).join("")}</body></html>`;
}


/** Opens the print window on the poster alone. Its title is the file name "Save as PDF" suggests. */
export const printPoster = (svg: string, title: string) => printPages([svg], title);

/** As `printPoster`, for several pages. */
export function printPages(svgs: string[], title: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  frame.srcdoc = printDocument(svgs, title);
  frame.onload = async () => {
    await frame.contentDocument?.fonts?.ready;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    // Some browsers return from print() before the dialog closes.
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
}

/** The poster drawn onto a white canvas, `pxPerMm` pixels to the millimetre. */
async function rasterize(svg: string, pxPerMm: number, widthMm: number, heightMm: number): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.decoding = "sync";
    img.src = url;
    await img.decode();
    // The font inside the SVG can land a moment after the image decodes; drawing waits for it.
    await new Promise((r) => setTimeout(r, 120));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(widthMm * pxPerMm);
    canvas.height = Math.round(heightMm * pxPerMm);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot draw images.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The image could not be made."))), type, quality));

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A PNG at 200 dpi: sharp on a phone and fine for a print shop. */
export async function downloadPng(svg: string, size: { width: number; height: number }, filename: string) {
  const canvas = await rasterize(svg, 200 / 25.4, size.width, size.height);
  save(await toBlob(canvas, "image/png"), filename);
}

/**
 * A one-page PDF (`page` sized, or as drawn) holding the poster as a 240 dpi JPEG: written by hand (a PDF that only shows
 * one image is a few objects), so no PDF library ships to the browser for it.
 */
export async function downloadPdf(svg: string, size: { width: number; height: number }, filename: string, page = size) {
  const canvas = await rasterize(svg, 240 / 25.4, size.width, size.height);
  const jpeg = new Uint8Array(await (await toBlob(canvas, "image/jpeg", 0.92)).arrayBuffer());
  save(imagePdf(jpeg, canvas.width, canvas.height, (page.width * 72) / 25.4, (page.height * 72) / 25.4), filename);
}

/** As `downloadPdf`, with a page for each drawing. They are drawn one at a time (each is a large picture); `onPage` hears which is next. */
export async function downloadPdfPages(svgs: string[], size: { width: number; height: number }, filename: string, page = size, onPage?: (n: number) => void) {
  const images: PdfImage[] = [];
  for (const [i, svg] of svgs.entries()) {
    onPage?.(i + 1);
    const canvas = await rasterize(svg, 240 / 25.4, size.width, size.height);
    images.push({ jpeg: new Uint8Array(await (await toBlob(canvas, "image/jpeg", 0.92)).arrayBuffer()), wPx: canvas.width, hPx: canvas.height });
    // Frees the picture now: some browsers hold only a few this large at once.
    canvas.width = canvas.height = 0;
  }
  save(imagesPdf(images, (page.width * 72) / 25.4, (page.height * 72) / 25.4), filename);
}

interface PdfImage {
  jpeg: Uint8Array;
  wPx: number;
  hPx: number;
}

/** A PDF of one page `wPt` × `hPt` points, filled by one JPEG of `wPx` × `hPx` pixels. */
export const imagePdf = (jpeg: Uint8Array, wPx: number, hPx: number, wPt: number, hPt: number): Blob => imagesPdf([{ jpeg, wPx, hPx }], wPt, hPt);

/** A PDF with a page `wPt` × `hPt` points for each image, which fills it. */
export function imagesPdf(images: PdfImage[], wPt: number, hPt: number): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const put = (c: string | Uint8Array) => {
    const bytes = typeof c === "string" ? enc.encode(c) : c;
    chunks.push(bytes);
    length += bytes.length;
  };
  const obj = (body: string | (() => void)) => {
    offsets.push(length);
    put(`${offsets.length} 0 obj\n`);
    if (typeof body === "string") put(body);
    else body();
    put("\nendobj\n");
  };
  const w = wPt.toFixed(2);
  const h = hPt.toFixed(2);
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;

  put("%PDF-1.4\n");
  obj("<< /Type /Catalog /Pages 2 0 R >>");
  // Three objects to a page: the page, its image, and the line that draws it.
  obj(`<< /Type /Pages /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${images.length} >>`);
  images.forEach(({ jpeg, wPx, hPx }, i) => {
    const first = 3 + i * 3;
    obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${first + 1} 0 R >> >> /Contents ${first + 2} 0 R >>`);
    obj(() => {
      put(`<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
      put(jpeg);
      put("\nendstream");
    });
    obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  });

  const xref = length;
  put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}
