/** Sheets of QR stickers: twelve to an A4 page, drawn as SVG in millimetres like the poster. */
import { BRAND_DARK, INK, MARK_DEFS, MUTED, mark, markWidth, qr, text } from "@/components/manage/poster-art";

export const STICKERS_PER_PAGE = 12;
const COLS = 3;
const ROWS = 4;
const MARGIN = 9;
const CELL_W = (210 - 2 * MARGIN) / COLS;
const CELL_H = (297 - 2 * MARGIN) / ROWS;
const QR_SIZE = 42;

/** One SVG page for every twelve codes. Each sticker shows its code, to be typed when it can't be scanned. */
export function stickerPages(codes: { code: string; url: string }[], fontFamily: string, fontCss = ""): string[] {
  return Array.from({ length: Math.ceil(codes.length / STICKERS_PER_PAGE) }, (_, page) => {
    const cells = codes.slice(page * STICKERS_PER_PAGE, (page + 1) * STICKERS_PER_PAGE).map(({ code, url }, i) => {
      const x = MARGIN + (i % COLS) * CELL_W;
      const y = MARGIN + Math.floor(i / COLS) * CELL_H;
      const mid = x + CELL_W / 2;
      const center = ' text-anchor="middle"';
      const nameW = markWidth(5) + 1.4 + 17;
      return [
        // The line to cut along.
        `<rect x="${x}" y="${y}" width="${CELL_W}" height="${CELL_H}" fill="none" stroke="${MUTED}" stroke-width="0.2" stroke-dasharray="1.6 1.2"/>`,
        mark(mid - nameW / 2, y + 3.5, 5),
        text(mid - nameW / 2 + markWidth(5) + 1.4, y + 7.6, "EasyStay", 4.2, 800, INK),
        qr(url, mid - QR_SIZE / 2, y + 11.5, QR_SIZE, "Q", true),
        text(mid, y + 58.8, "Scan to see rooms & rent", 3.9, 800, BRAND_DARK, center),
        text(mid, y + 64.4, code, 3.6, 600, MUTED, `${center} letter-spacing="0.4"`),
      ].join("");
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" class="es-poster" width="210mm" height="297mm" viewBox="0 0 210 297" role="img" aria-label="QR stickers, page ${page + 1}">
<defs><style>${fontCss}.es-poster text{font-family:${fontFamily}}</style>${MARK_DEFS}</defs>
<rect width="210" height="297" fill="#ffffff"/>
${cells.join("\n")}
</svg>`;
  });
}
