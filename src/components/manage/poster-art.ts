/**
 * The listing poster: one A4 page drawn as SVG (1 unit = 1 mm), so the preview, the printed page,
 * the PDF and the PNG are all the same picture. Pure: text is measured by the caller, so this
 * runs the same in the browser and in tests.
 */
import qrcode from "qrcode-generator";
import { AMENITY_LABEL, SHARING_LABEL } from "@/lib/domain/catalog";
import type { Amenity, Furnishing, Gender, PropertyType, SharingOption } from "@/lib/domain/types";

/** Width in mm of `text` set at `size` mm in Plus Jakarta Sans of `weight`. */
export type Measure = (text: string, weight: number, size: number) => number;

export type PosterIcon = "bed" | "people" | "food" | "wifi" | "ac" | "parking" | "bath" | "sofa";
export interface PosterChip {
  icon: PosterIcon;
  label: string;
}

export interface PosterSpec {
  headline: string;
  title: string;
  /** "Koramangala, Bengaluru". */
  place: string;
  /** Null hides the rent. */
  rent: number | null;
  /** "from ₹X" rather than "₹X": a PG's rent differs by room. */
  rentFrom: boolean;
  chips: PosterChip[];
  /** What the QR codes hold: the property's QR link. */
  url: string;
  /** The property's website link, printed to be typed; empty prints none. */
  website: string;
  /** Printed as typed; empty prints none. */
  phone: string;
  /** A strip of tear-off slips along the bottom, each with a small QR code. */
  tabs: boolean;
  /** An outlined headline board instead of a solid one. */
  inkSaver: boolean;
  /** "To Let" beside the QR code, over what a scan gives, whatever the headline says. */
  toLet?: boolean;
  /** The QR code's own letters, small in the corner of its box, to be typed when it can't be scanned. */
  code?: string;
}

/** The listing facts a poster is made from (an owner's listing card has them all). */
export interface PosterListing {
  title: string;
  type: PropertyType;
  sharing: SharingOption;
  rent: number;
  locality: string;
  city: string;
  availableFor: Gender;
  furnishing: Furnishing | null;
  food: boolean;
  amenities: Amenity[];
}

const WHO: Record<Gender, string> = { female: "Women only", male: "Men only", anyone: "Open to all" };
const AMENITY_ICON: Record<Amenity, PosterIcon> = { wifi: "wifi", ac: "ac", parking: "parking", attached_bath: "bath" };

/** What the listing offers, most useful first: what you get, who it is for, then comforts. */
export function posterChips(l: PosterListing): PosterChip[] {
  const chips: PosterChip[] = [{ icon: "bed", label: SHARING_LABEL[l.sharing] }];
  if (l.type === "pg" || l.availableFor !== "anyone") chips.push({ icon: "people", label: WHO[l.availableFor] });
  if (l.food) chips.push({ icon: "food", label: "Food included" });
  for (const a of l.amenities) chips.push({ icon: AMENITY_ICON[a], label: AMENITY_LABEL[a] });
  if (l.furnishing === "furnished") chips.push({ icon: "sofa", label: "Furnished" });
  if (l.furnishing === "semi") chips.push({ icon: "sofa", label: "Semi-furnished" });
  return chips;
}

/** Headlines that suit the listing, the first being the default. */
export function posterHeadlines(l: Pick<PosterListing, "type" | "sharing" | "availableFor">): string[] {
  if (l.type === "pg") {
    const forWho = l.availableFor === "female" ? "PG for women" : l.availableFor === "male" ? "PG for men" : "PG for everyone";
    return [forWho, "Rooms available", "Beds available", "To Let"];
  }
  if (l.type === "flat") return [`${SHARING_LABEL[l.sharing]} for rent`, "Flat for rent", "To Let"];
  return ["Room for rent", "Rooms available", "To Let"];
}

export const HEADLINE_MAX = 32;
export const PHONE_MAX = 24;

/* ------------------------------------------------------------------ drawing */

export const INK = "#1e1b1f";
export const MUTED = "#4f4a50";
const BRAND = "#d62843";
export const BRAND_DARK = "#a81e33";
const PAGE_W = 210;
const PAGE_H = 297;
/** Kept clear of the edge: most printers cannot print the last few millimetres. */
const M = 12;
const W = PAGE_W - 2 * M;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (v: number) => String(Math.round(v * 100) / 100);
const rupees = (v: number) => `₹${new Intl.NumberFormat("en-IN").format(v)}`;

/** Lucide icons (ISC), on their 24-unit grid. */
const ICON: Record<PosterIcon | "phone" | "scissors", string> = {
  bed: '<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/>',
  people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/>',
  food: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
  ac: '<path d="m10 20-1.25-2.5L6 18"/><path d="M10 4 8.75 6.5 6 6"/><path d="m14 20 1.25-2.5L18 18"/><path d="m14 4 1.25 2.5L18 6"/><path d="m17 21-3-6h-4"/><path d="m17 3-3 6 1.5 3"/><path d="M2 12h6.5L10 9"/><path d="m20 10-1.5 2 1.5 2"/><path d="M22 12h-6.5L14 15"/><path d="m4 10 1.5 2L4 14"/><path d="m7 21 3-6-1.5-3"/><path d="m7 3 3 6h4"/>',
  parking: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  bath: '<path d="M10 4 8 6"/><path d="M17 19v2"/><path d="M2 12h20"/><path d="M7 19v2"/><path d="M9 5 7.621 3.621A2.121 2.121 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  sofa: '<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"/><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M4 18v2"/><path d="M20 18v2"/><path d="M12 4v9"/>',
  phone: '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/>',
};
const icon = (name: keyof typeof ICON, x: number, y: number, size: number, color: string, stroke = 2) =>
  `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</g>`;

/** The EasyStay mark (the four capsules of the logo), `h` mm tall with its top-left at x, y. */
const MARK_BOX = { x: 30, y: -2, w: 152, h: 134 };
export function mark(x: number, y: number, h: number, mono?: string) {
  const w = (h * MARK_BOX.w) / MARK_BOX.h;
  const f = (grad: string, solid: string) => (mono ? `fill="${mono}"` : `fill="${grad ? `url(#${grad})` : solid}"`);
  return `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" viewBox="${MARK_BOX.x} ${MARK_BOX.y} ${MARK_BOX.w} ${MARK_BOX.h}">
    <rect x="101.029" width="32" height="88.3775" rx="16" transform="rotate(31 101.029 0)" ${f("es-mark-a", "")}/>
    <rect x="126.168" y="42.9216" width="32" height="82.1226" rx="16" transform="rotate(31 126.168 42.9216)" ${f("es-mark-b", "")}/>
    <rect x="150.481" y="85.9469" width="32" height="32" rx="16" transform="rotate(31 150.481 85.9469)" ${f("", "#FF2A56")}/>
    <rect x="50.4812" y="85.9469" width="32" height="32" rx="16" transform="rotate(31 50.4812 85.9469)" ${f("", "#FF2E57")}/>
  </svg>`;
}
export const markWidth = (h: number) => (h * MARK_BOX.w) / MARK_BOX.h;
export const MARK_DEFS = `<linearGradient id="es-mark-a" x1="117.029" y1="0" x2="117.029" y2="88.3775" gradientUnits="userSpaceOnUse"><stop stop-color="#FF9289"/><stop offset="1" stop-color="#FF2A56"/></linearGradient>
  <linearGradient id="es-mark-b" x1="142.168" y1="42.9216" x2="142.168" y2="125.044" gradientUnits="userSpaceOnUse"><stop offset="0.289479" stop-color="#FF6070"/><stop offset="1" stop-color="#FF2453"/></linearGradient>`;

/** Lines of `words` (joined by `sep`) that fit `width`, or null when more than `maxLines` are needed. */
function wrap(m: Measure, words: string[], sep: string, weight: number, size: number, width: number, maxLines: number): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? line + sep + w : w;
    if (m(next, weight, size) <= width) line = next;
    else {
      if (line) lines.push(line);
      line = w;
      if (m(w, weight, size) > width) return null;
    }
  }
  if (line) lines.push(line);
  return lines.length <= maxLines ? lines : null;
}

/** Shortens `text` with an ellipsis until it fits `width`. */
function clip(m: Measure, text: string, weight: number, size: number, width: number): string {
  if (m(text, weight, size) <= width) return text;
  let t = text;
  while (t.length > 1 && m(`${t}…`, weight, size) > width) t = t.slice(0, -1);
  // At a word's end when that keeps most of the line.
  const space = t.lastIndexOf(" ");
  if (space > t.length * 0.6) t = t.slice(0, space);
  return `${t.trimEnd().replace(/[,;:–-]$/, "")}…`;
}

/** The largest size from `max` down to `min` at which `text` fits in `maxLines` lines; at `min`, the last line is cut short. */
function fit(m: Measure, text: string, weight: number, max: number, min: number, width: number, maxLines: number, sep = " ") {
  const words = sep === " " ? text.split(/\s+/).filter(Boolean) : text.split(/(?<=\/)/);
  for (let size = max; size >= min; size -= 0.5) {
    const lines = wrap(m, words, sep === " " ? " " : "", weight, size, width, maxLines);
    if (lines) return { size, lines };
  }
  // Too long even at the smallest size: fill the lines a character at a time and cut the last.
  const lines: string[] = [];
  let rest = text;
  while (rest && lines.length < maxLines - 1) {
    let i = rest.length;
    while (i > 1 && m(rest.slice(0, i), weight, min) > width) i--;
    const space = rest.lastIndexOf(" ", i);
    const cut = sep === " " && space > 0 && i < rest.length ? space : i;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) lines.push(clip(m, rest, weight, min, width));
  return { size: min, lines };
}

export const text = (x: number, y: number, s: string, size: number, weight: number, fill: string, extra = "") =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" font-weight="${weight}" fill="${fill}"${extra}>${esc(s)}</text>`;

/** A QR code `size` mm square, as one path of row runs (so no seams between modules). */
export function qr(data: string, x: number, y: number, size: number, level: "M" | "Q") {
  const q = qrcode(0, level);
  q.addData(data);
  q.make();
  const count = q.getModuleCount();
  const cell = size / count;
  let d = "";
  for (let r = 0; r < count; r++) {
    let c = 0;
    while (c < count) {
      if (!q.isDark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < count && q.isDark(r, c)) c++;
      d += `M${start} ${r}h${c - start}v1h${start - c}z`;
    }
  }
  return `<path transform="translate(${n(x)} ${n(y)}) scale(${n(cell)})" d="${d}" fill="${INK}" shape-rendering="crispEdges"/>`;
}

/** The poster as a standalone SVG document. `fontCss` (optional @font-face rules) travels inside it. */
export function posterSvg(p: PosterSpec, m: Measure, fontFamily: string, fontCss = ""): string {
  const parts: string[] = [];
  const tabH = 36;
  const bottom = p.tabs ? PAGE_H - M - tabH - 7 : PAGE_H - M;

  // Brand line: the mark and the name.
  const logoH = 11;
  parts.push(mark(M, M, logoH));
  parts.push(text(M + markWidth(logoH) + 2.6, M + 8.6, "EasyStay", 8.4, 800, INK, ' letter-spacing="-0.15"'));

  /** The headline board, the place and what it offers, `k` times their smallest size, with `air` mm more between them. */
  const words = (k: number, air: number) => {
    const parts: string[] = [];
    // The headline board: what a "to let" sign is, from across the street.
    const boardY = M + logoH + 6;
    const pad = 11;
    const innerW = W - 2 * pad;
    const headline = p.headline || "Rooms available";
    const head = m(headline, 800, 34 * k) <= innerW ? { size: 34 * k, lines: [headline] } : fit(m, headline, 800, 28 * k, 13, innerW, 2);
    const lineH = head.size * 1.02;
    const showRent = p.rent != null && p.rent > 0;
    const rentSize = 13 * k;
    const boardH = pad + head.lines.length * lineH + (showRent ? 7 + rentSize * 0.76 : -head.size * 0.24) + pad;
    const onBoard = p.inkSaver ? BRAND_DARK : "#ffffff";
    if (p.inkSaver) {
      parts.push(`<rect x="${n(M + 0.9)}" y="${n(boardY + 0.9)}" width="${n(W - 1.8)}" height="${n(boardH - 1.8)}" rx="5" fill="#ffffff" stroke="${BRAND}" stroke-width="1.8"/>`);
    } else {
      parts.push(`<rect x="${M}" y="${n(boardY)}" width="${W}" height="${n(boardH)}" rx="6" fill="${BRAND}"/>`);
      // The mark again, large and faint, running off the board's right edge.
      parts.push(`<clipPath id="es-board"><rect x="${M}" y="${n(boardY)}" width="${W}" height="${n(boardH)}" rx="6"/></clipPath>`);
      parts.push(`<g clip-path="url(#es-board)" opacity="0.13">${mark(M + W - boardH * 0.95, boardY + boardH * 0.12, boardH * 1.15, "#ffffff")}</g>`);
    }
    let y = boardY + pad + head.size * 0.76;
    for (const line of head.lines) {
      parts.push(text(M + pad, y, line, head.size, 800, onBoard, ' letter-spacing="-0.4"'));
      y += lineH;
    }
    if (showRent) {
      const ry = y - lineH + head.size * 0.24 + 7 + rentSize * 0.76;
      const amount = rupees(p.rent!);
      const from = p.rentFrom ? "from " : "";
      parts.push(
        `<text x="${n(M + pad)}" y="${n(ry)}" fill="${onBoard}">` +
          (from ? `<tspan font-size="6.2" font-weight="600">${from}</tspan>` : "") +
          `<tspan font-size="${rentSize}" font-weight="800">${esc(amount)}</tspan>` +
          `<tspan font-size="6.2" font-weight="600"> a month</tspan></text>`,
      );
    }

    // The place itself.
    y = boardY + boardH + 10 * k + air;
    const title = fit(m, p.title, 800, 11 * k, 7, W, p.tabs ? 1 : 2);
    y += title.size * 0.76;
    for (const line of title.lines) {
      parts.push(text(M, y, line, title.size, 800, INK, ' letter-spacing="-0.15"'));
      y += title.size * 1.12;
    }
    y += -title.size * 1.12 + 7.4 * k;
    if (p.place) {
      parts.push(text(M, y, clip(m, p.place, 600, 5.4 * k, W), 5.4 * k, 600, MUTED));
      y += 5 * k;
    }

    // What it offers, as outlined chips: they survive a black-and-white photocopy.
    const chipH = 10 * k;
    const chipText = 4.3 * k;
    const gap = 2.6;
    const rows = p.tabs ? 1 : 2;
    let cx = M;
    let row = 0;
    let cy = y + 4 * k + air / 2;
    for (const c of p.chips) {
      const label = clip(m, c.label, 700, chipText, W - 16 * k);
      const cw = 10.4 * k + m(label, 700, chipText) + 3.8 * k;
      if (cx > M && cx + cw > M + W) {
        if (++row >= rows) break;
        cx = M;
        cy += chipH + gap;
      }
      parts.push(`<rect x="${n(cx + 0.2)}" y="${n(cy + 0.2)}" width="${n(cw - 0.4)}" height="${n(chipH - 0.4)}" rx="${n((chipH - 0.4) / 2)}" fill="#ffffff" stroke="${INK}" stroke-width="0.4"/>`);
      parts.push(icon(c.icon, cx + 3.4 * k, cy + (chipH - 5 * k) / 2, 5 * k, INK));
      parts.push(text(cx + 10.4 * k, cy + chipH / 2 + chipText * 0.36, label, chipText, 700, INK));
      cx += cw + gap;
    }
    return { parts, end: p.chips.length ? cy + chipH : y };
  };

  // The words are set as large as leaves a QR code of a good size; slips take the room they would grow into.
  const qPad = 8;
  const wanted = p.tabs ? 38 : p.toLet ? 84 : 76;
  const room = (end: number) => bottom - end - 9 - 2 * qPad;
  const k = (p.tabs ? [] : [1.5, 1.4, 1.3, 1.2, 1.1]).find((x) => room(words(x, 0).end) >= wanted) ?? 1;
  const qMax = p.tabs ? 74 : 92;
  // Room still left over is shared between the parts, so no empty band stays in the middle.
  const spare = Math.max(0, room(words(k, 0).end) - qMax);
  const above = words(k, Math.min(14, spare / 2.5));
  parts.push(...above.parts);

  const top = above.end + 9;
  const qSize = Math.max(38, Math.min(qMax, room(above.end)));
  const blockH = qSize + 2 * qPad;
  const blockY = Math.max(top, bottom - blockH);
  parts.push(`<rect x="${n(M + 0.3)}" y="${n(blockY)}" width="${n(W - 0.6)}" height="${n(blockH)}" rx="5" fill="#ffffff" stroke="${INK}" stroke-width="0.6"/>`);
  parts.push(qr(p.url, M + qPad, blockY + qPad, qSize, "Q"));

  // Beside the code: what a scan gives, the link and the number, together at mid-height.
  const tx = M + qPad + qSize + 8;
  const tw = M + W - qPad - tx;
  const big = qSize >= 70;
  const link = p.website.replace(/^https?:\/\//, "");
  const linkFit = link ? fit(m, link, 600, 3.9, 3, tw, 2, "/") : null;
  const linkH = linkFit ? 4.5 + linkFit.size * (0.76 + (linkFit.lines.length - 1) * 1.3) : 0;
  const phone = p.phone.trim();
  const tagText = "Straight from the owner. No brokerage.";
  const tagSize = big ? 4.6 : 3.9;
  const tag = { size: tagSize, lines: m(tagText, 600, tagSize) <= tw ? [tagText] : ["Straight from the owner.", "No brokerage."] };
  /** Those words at `z` times their full size. */
  const column = (z: number) => {
    const between = (big ? 8 : 4) * z;
    const letSize = p.toLet ? Math.min((big ? 18 : 10) * z, tw / Math.max(1, m("To Let", 800, 1))) : 0;
    const letH = p.toLet ? letSize * 0.72 + between : 0;
    const scan = p.toLet ? fit(m, "Scan here", 800, (big ? 12 : 7.6) * z, 4.4, tw, 1) : fit(m, "Scan to see photos, rent & book a visit", 800, (big ? 10.5 : 7.6) * z, 4.4, tw, 3);
    const scanH = scan.size * (0.76 + (scan.lines.length - 1) * 1.16);
    const ps = Math.min((big ? 11 : 8) * z, Math.max(5, (tw - 11) / Math.max(1, m(phone, 800, 1))));
    const phoneH = phone ? between + ps * 0.76 : 0;
    const tagH = between + tag.size * (0.76 + (tag.lines.length - 1) * 1.3);
    return { between, letSize, letH, scan, scanH, ps, phoneH, height: letH + scanH + linkH + phoneH + tagH };
  };
  // Full size when that is no taller than the code beside it, else as large as is.
  const { between, letSize, letH, scan, scanH, ps, phoneH, height } = [1, 0.93, 0.86, 0.79, 0.72, 0.65].map(column).find((c) => c.height <= qSize) ?? column(0.58);
  let ty = blockY + Math.max(qPad, (blockH - height) / 2);
  if (p.toLet) parts.push(text(tx, ty + letSize * 0.72, "To Let", letSize, 800, BRAND, ' letter-spacing="-0.3"'));
  ty += letH;
  scan.lines.forEach((line, i) => parts.push(text(tx, ty + scan.size * (0.76 + i * 1.16), line, scan.size, 800, INK)));
  ty += scanH;
  linkFit?.lines.forEach((line, i) => parts.push(text(tx, ty + 4.5 + linkFit.size * (0.76 + i * 1.3), line, linkFit.size, 600, MUTED)));
  ty += linkH;
  if (phone) {
    const py = ty + phoneH;
    const is = ps * 0.8;
    parts.push(icon("phone", tx, py - ps * 0.38 - is / 2, is, INK, 2.2));
    parts.push(text(tx + is + 2.2, py, clip(m, phone, 800, ps, tw - is - 2.2), ps, 800, INK));
    ty = py;
  }
  tag.lines.forEach((line, i) => parts.push(text(tx, ty + between + tag.size * (0.76 + i * 1.3), line, tag.size, 600, MUTED)));

  if (p.code) parts.push(text(M + W - 4, bottom - 3.6, p.code, 3, 600, MUTED, ' text-anchor="end" letter-spacing="0.3"'));

  // Tear-off slips: each a small QR code and the name, cut apart along the dashes.
  if (p.tabs) {
    const ty0 = PAGE_H - M - tabH;
    const count = 7;
    const tw0 = W / count;
    const dash = `stroke="${MUTED}" stroke-width="0.35" stroke-dasharray="1.6 1.2"`;
    parts.push(`<line x1="${M}" y1="${n(ty0)}" x2="${M + W}" y2="${n(ty0)}" ${dash}/>`);
    parts.push(`<rect x="${M + 2}" y="${n(ty0 - 3)}" width="7" height="6" fill="#ffffff"/>`);
    parts.push(icon("scissors", M + 3, ty0 - 2.5, 5, MUTED, 1.8));
    const slipName = clip(m, p.title, 700, 2.6, tw0 - 3);
    const slipLine = phone ? clip(m, phone, 700, 2.6, tw0 - 3) : "easystay.in";
    for (let i = 0; i < count; i++) {
      const x0 = M + i * tw0;
      if (i > 0) parts.push(`<line x1="${n(x0)}" y1="${n(ty0)}" x2="${n(x0)}" y2="${PAGE_H - M}" ${dash}/>`);
      const qs = Math.min(tw0 - 6, 19);
      parts.push(qr(p.url, x0 + (tw0 - qs) / 2, ty0 + 3.5, qs, "M"));
      const mid = ` text-anchor="middle"`;
      parts.push(text(x0 + tw0 / 2, ty0 + 3.5 + qs + 4.6, slipName, 2.6, 700, INK, mid));
      parts.push(text(x0 + tw0 / 2, ty0 + 3.5 + qs + 8.4, slipLine, 2.6, 600, MUTED, mid));
    }
  }

  const style = `${fontCss}.es-poster text{font-family:${fontFamily}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" class="es-poster" width="${PAGE_W}mm" height="${PAGE_H}mm" viewBox="0 0 ${PAGE_W} ${PAGE_H}" role="img" aria-label="${esc(`Poster: ${p.toLet ? "To Let, " : ""}${p.headline}, ${p.title}`)}">
<defs><style>${style}</style>${MARK_DEFS}</defs>
<rect width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>
${parts.join("\n")}
</svg>`;
}

export const POSTER_SIZE_MM = { width: PAGE_W, height: PAGE_H };

/* ------------------------------------------------------------------- banner */

export interface BannerSpec {
  headline: string;
  title: string;
  /** "Koramangala, Bengaluru". */
  place: string;
  chips: PosterChip[];
  /** What the QR code holds: the property's QR link. It isn't printed as text. */
  url: string;
  /** Printed as typed; empty prints none. */
  phone: string;
  /** The QR code's own letters, small under it, to be typed when it can't be scanned. */
  code?: string;
}

/** Drawn at 600 × 300 units: twice as wide as it is tall, the shape print shops call 6 × 3 ft. */
const BW = 600;
const BH = 300;
export const BANNER_SIZE_MM = { width: BW, height: BH };
/** The size it is printed at: 6 × 3 ft. */
export const BANNER_PRINT_MM = { width: 1828.8, height: 914.4 };

/** The property's banner as a standalone SVG: what's on offer on the left, "To Let" over a large QR code on the right. */
export function bannerSvg(p: BannerSpec, m: Measure, fontFamily: string, fontCss = ""): string {
  const parts: string[] = [];
  const pad = 26;
  const split = 372;
  const inner = split - 2 * pad;

  parts.push(`<clipPath id="es-banner"><rect width="${split}" height="${BH}"/></clipPath>`);
  parts.push(`<rect width="${split}" height="${BH}" fill="${BRAND}"/>`);
  parts.push(`<g clip-path="url(#es-banner)" opacity="0.1">${mark(split - 215, 82, 250, "#ffffff")}</g>`);
  parts.push(mark(pad, 24, 20, "#ffffff"));
  parts.push(text(pad + markWidth(20) + 5, 39.6, "EasyStay", 15.5, 800, "#ffffff"));

  // The phone number sits on the bottom edge; the words above it take the room that is left.
  const phone = p.phone.trim();
  const bottom = phone ? 232 : BH - pad;
  const headline = p.headline || "Rooms available";
  // A short headline ("PG for men") goes on one line, larger, so it fills its side as a long one does.
  const big = phone ? 52 : 76;
  const oneLine = m(headline, 800, big) <= inner;
  const top = 58;
  const chipH = 22;
  /** The words from y = 0 down, `air` times the tightest gaps, the headline at most `max`; `whole` when every chip has room. */
  const words = (max: number, air: number) => {
    const head = oneLine ? { size: Math.min(big, max * 1.41), lines: [headline] } : fit(m, headline, 800, max, 28, inner, 2);
    const title = fit(m, p.title, 800, 25, 16, inner, head.lines.length > 1 ? 1 : 2);
    const out: string[] = [];
    let y = head.size * 0.72;
    head.lines.forEach((line, i) => out.push(text(pad, y + i * head.size * 1.04, line, head.size, 800, "#ffffff", ' letter-spacing="-0.8"')));
    y += (head.lines.length - 1) * head.size * 1.04 + 16 * air + title.size * 0.72;
    title.lines.forEach((line, i) => out.push(text(pad, y + i * title.size * 1.14, line, title.size, 800, "#ffffff")));
    y += (title.lines.length - 1) * title.size * 1.14;
    if (p.place) {
      y += 9 * air + 10;
      out.push(text(pad, y, clip(m, p.place, 600, 14, inner), 14, 600, "#ffffff"));
    }
    let height = y + 3;
    let whole = true;
    let cx = pad;
    let cy = y + 12 * air;
    for (const c of p.chips) {
      const cw = 8 + 12 + 5 + m(c.label, 700, 10.5) + 9;
      if (cx > pad && cx + cw > pad + inner) {
        cx = pad;
        cy += chipH + 6;
      }
      if (cy + chipH > bottom - top) {
        whole = false;
        break;
      }
      out.push(`<rect x="${n(cx)}" y="${n(cy)}" width="${n(cw)}" height="${chipH}" rx="${chipH / 2}" fill="#ffffff"/>`);
      out.push(icon(c.icon, cx + 8, cy + 5, 12, BRAND_DARK, 2.2));
      out.push(text(cx + 25, cy + 14.8, c.label, 10.5, 700, BRAND_DARK));
      cx += cw + 6;
      height = cy + chipH;
    }
    return { out, height, whole: whole && height <= bottom - top };
  };
  // Rather a slightly smaller headline than words pressed together or chips left out.
  const sizes = phone ? [40, 36, 32] : [54, 50, 46, 42];
  const block = sizes.flatMap((max) => [1.6, 1.3].map((air) => words(max, air))).find((b) => b.whole) ?? words(sizes[sizes.length - 1], 1);
  // Midway between the logo and the bottom edge, so what is left over is shared above and below.
  const down = top + Math.max(0, bottom - top - block.height) / 2;
  parts.push(`<g transform="translate(0 ${n(down)})">${block.out.join("")}</g>`);
  if (phone) {
    const ps = Math.min(34, (inner - 36) / Math.max(1, m(phone, 800, 1)));
    parts.push(icon("phone", pad, 243, 27, "#ffffff", 2.2));
    parts.push(text(pad + 36, 256.5 + ps * 0.36, phone, ps, 800, "#ffffff"));
  }

  // The QR code, large on plain white so it scans from a few steps away.
  const mid = (split + BW) / 2;
  const size = 168;
  const center = ' text-anchor="middle"';
  parts.push(text(mid, 51.5, "To Let", 36, 800, BRAND, `${center} letter-spacing="-0.6"`));
  parts.push(qr(p.url, mid - size / 2, 70, size, "Q"));
  parts.push(text(mid, 263, "Scan here", 18, 800, BRAND_DARK, center));
  parts.push(text(mid, 277, "Straight from the owner. No brokerage.", 7.5, 600, MUTED, center));
  if (p.code) parts.push(text(mid, 289, p.code, 6.5, 600, MUTED, `${center} letter-spacing="0.6"`));

  return `<svg xmlns="http://www.w3.org/2000/svg" class="es-poster" width="${BW}mm" height="${BH}mm" viewBox="0 0 ${BW} ${BH}" role="img" aria-label="${esc(`Banner: To Let, ${p.headline}, ${p.title}`)}">
<defs><style>${fontCss}.es-poster text{font-family:${fontFamily}}</style></defs>
<rect width="${BW}" height="${BH}" fill="#ffffff"/>
${parts.join("\n")}
</svg>`;
}
