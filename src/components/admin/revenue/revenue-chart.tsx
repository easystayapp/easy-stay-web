"use client";

import { useEffect, useId, useRef, useState } from "react";
import { rupees } from "@/lib/client/admin-api";
import type { AdminRevenueMonth } from "@/types/api";

/**
 * Fixed colours, one per plan, in the order they stack (Premium at the base). The pair was run
 * through the colour checker on the white card: it clears colour-blind separation, and the orange
 * sits just under 3:1, so the legend names both and the table view under the chart gives every value.
 */
export const PLAN_SERIES = [
  { key: "premium", label: "Premium", color: "#257de0" },
  { key: "multi", label: "Pro", color: "#f47230" },
  { key: "other", label: "Other", color: "#8a8a8a" },
] as const;

const HEIGHT = 220;
const PAD = { top: 22, right: 4, bottom: 26, left: 48 };
const GAP = 2;
const RADIUS = 4;
const GRID = "rgb(30 27 31 / 0.07)";
const FRAME = "rgb(30 27 31 / 0.14)";
/** The legend's swatch for the month still being counted: the same stripes its column wears, in grey. */
const STRIPES = "repeating-linear-gradient(135deg, rgb(30 27 31 / 0.6) 0 2px, rgb(30 27 31 / 0.16) 2px 4px)";

const COMPACT = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
/** ₹950 · ₹12K · ₹1.2L, one style for the whole axis. */
export const shortRupees = (n: number) => (n < 1000 ? `₹${n}` : `₹${COMPACT.format(n)}`);
const monthDate = (m: string) => new Date(`${m}-01T00:00:00Z`);
export const monthShort = (m: string) => monthDate(m).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
export const monthLong = (m: string) => monthDate(m).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const monthTotal = (m: AdminRevenueMonth) => m.premium + m.multi + m.other;

/** A clean step so the axis shows at most four gaps: 1, 2, 5 × 10ⁿ. */
function niceStep(max: number) {
  const raw = Math.max(100, max) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((x) => x * mag).find((s) => s >= raw) ?? 10 * mag;
}

/** A column segment from the baseline up: only the top of the whole column is rounded. */
function segment(x: number, y: number, w: number, h: number, round: boolean) {
  if (h <= 0) return "";
  const r = round ? Math.min(RADIUS, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ""}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ""}V${y + h}Z`;
}

/**
 * Money received each month, stacked by plan. Hover or focus a month for its figures; click it
 * to show that month's payments in the ledger (`selected`, click again to clear). The last month
 * is the one still running: its column is striped and it is called "so far" wherever it is named.
 */
export function RevenueChart({ months, selected, onSelect }: { months: AdminRevenueMonth[]; selected: string | null; onSelect: (m: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // useId can contain characters a url(#…) reference does not accept.
  const stripes = `stripes${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const current = months.length - 1;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const series = PLAN_SERIES.filter((s) => s.key !== "other" || months.some((m) => m.other > 0));
  const totals = months.map(monthTotal);
  const top = Math.max(0, ...totals);
  const step = niceStep(top);
  const yMax = step * Math.max(1, Math.ceil((top * 1.08) / step));
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, months.length);
  const barW = Math.max(6, Math.min(36, band * 0.62));
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  // Value labels are kept to two: the best month and this month.
  const best = top > 0 ? totals.indexOf(top) : -1;
  const labelled = new Set([best, current].filter((i) => i >= 0 && totals[i] > 0));
  const shown = hover ?? null;

  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-2" aria-label="Legend">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
            {s.label}
          </li>
        ))}
        {current >= 0 && (
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: STRIPES }} aria-hidden />
            {monthShort(months[current].month)}, so far
          </li>
        )}
      </ul>
      <div ref={box} className="relative" style={{ height: HEIGHT }} onMouseLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden>
            <defs>
              {series.map((s) => (
                <pattern key={s.key} id={`${stripes}${s.key}`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width={5} height={5} fill={s.color} fillOpacity={0.22} />
                  <rect width={2.5} height={5} fill={s.color} />
                </pattern>
              ))}
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? FRAME : GRID} />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-2 text-[11px] tabular-nums">
                  {shortRupees(t)}
                </text>
              </g>
            ))}
            {months.map((m, i) => {
              const cx = PAD.left + band * i + band / 2;
              const x = cx - barW / 2;
              const dim = selected !== null && selected !== m.month;
              const parts = series.map((s) => ({ s, v: m[s.key] })).filter((p) => p.v > 0);
              let base = 0;
              return (
                <g key={m.month} opacity={dim ? 0.35 : 1}>
                  {hover === i && <rect x={PAD.left + band * i + 1} y={PAD.top} width={band - 2} height={plotH} rx={6} fill="rgb(30 27 31 / 0.04)" />}
                  {parts.map((p, j) => {
                    const y0 = y(base);
                    const y1 = y(base + p.v);
                    base += p.v;
                    // A 2px gap of card colour between plans; the top segment carries the rounded end.
                    const h = y0 - y1 - (j > 0 ? GAP : 0);
                    return <path key={p.s.key} d={segment(x, y1, barW, Math.max(1, h), j === parts.length - 1)} fill={i === current ? `url(#${stripes}${p.s.key})` : p.s.color} />;
                  })}
                  {labelled.has(i) && (
                    <text x={cx} y={y(totals[i]) - 6} textAnchor="middle" className="fill-ink text-[11px] font-semibold tabular-nums">
                      {band >= 52 ? rupees(totals[i]) : shortRupees(totals[i])}
                    </text>
                  )}
                  {i === current && labelled.has(i) && (
                    <text x={cx} y={y(totals[i]) - 19} textAnchor="middle" className="fill-muted-2 text-[10px]">
                      so far
                    </text>
                  )}
                  <text x={cx} y={HEIGHT - 8} textAnchor="middle" className={`text-[11px] ${selected === m.month ? "fill-ink font-bold" : "fill-muted-2"}`}>
                    {band < 30 && i % 2 === 1 ? "" : monthShort(m.month)}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
        {/* One button per month, the whole column high: easier to hit than the bar, and reachable by keyboard. */}
        <div className="absolute inset-y-0 flex" style={{ left: PAD.left, right: PAD.right, top: PAD.top, bottom: PAD.bottom }}>
          {months.map((m, i) => (
            <button
              key={m.month}
              type="button"
              className="h-full flex-1 rounded-md focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand"
              aria-pressed={selected === m.month}
              aria-label={`${monthLong(m.month)}${i === current ? ", so far" : ""}: ${rupees(totals[i])} from ${m.payments} ${m.payments === 1 ? "payment" : "payments"}. Show its payments.`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect(selected === m.month ? null : m.month)}
            />
          ))}
        </div>
        {shown !== null && width > 0 && <Tooltip m={months[shown]} soFar={shown === current} series={series} left={PAD.left + band * shown + band / 2} width={width} top={y(totals[shown])} />}
      </div>
    </div>
  );
}

function Tooltip({ m, soFar, series, left, width, top }: { m: AdminRevenueMonth; soFar: boolean; series: readonly (typeof PLAN_SERIES)[number][]; left: number; width: number; top: number }) {
  const W = 184;
  const x = Math.min(Math.max(0, left - W / 2), width - W);
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute z-10 rounded-xl border border-ink/[0.08] bg-white px-3 py-2.5 text-xs shadow-[0_12px_28px_-12px_rgb(30_27_31/0.35)]"
      style={{ left: x, width: W, top: Math.max(0, top - 104) }}
    >
      <p className="mb-1.5 font-bold text-ink">
        {monthLong(m.month)}
        {soFar && <span className="font-normal text-muted-2"> · so far</span>}
      </p>
      {series.map((s) => (
        <p key={s.key} className="flex items-center justify-between gap-2 text-muted-2">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-[2px]" style={{ background: s.color }} aria-hidden />
            {s.label}
          </span>
          <span className="font-semibold text-ink tabular-nums">{rupees(m[s.key])}</span>
        </p>
      ))}
      <p className="mt-1.5 flex justify-between border-t border-ink/[0.07] pt-1.5 text-muted-2">
        {m.payments} {m.payments === 1 ? "payment" : "payments"}
        <span className="font-bold text-ink tabular-nums">{rupees(monthTotal(m))}</span>
      </p>
    </div>
  );
}
