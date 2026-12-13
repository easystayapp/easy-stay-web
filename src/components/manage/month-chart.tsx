"use client";

import { useEffect, useRef, useState } from "react";
import { monthStart } from "@/lib/manage/models";
import type { MonthStats } from "@/lib/manage/premium";
import { monthShort, rupees, rupeesShort } from "./ui";

/**
 * Two measures on one rupee axis. The pair was checked for colour-blind separation on the white
 * card; the legend, the readout and the table below the chart name them too.
 */
export const MONEY_SERIES = [
  { key: "collected", label: "Rent received", color: "#16803c" },
  { key: "expenses", label: "Expenses", color: "#6d3fc0" },
] as const;

const HEIGHT = 220;
const PAD = { top: 10, right: 8, bottom: 26, left: 44 };
const GRID = "rgb(30 27 31 / 0.07)";
const BASE = "rgb(30 27 31 / 0.2)";
const letter = (m: string) => monthStart(m).toLocaleDateString("en-IN", { month: "short" });

/** A clean step so the axis shows at most four gaps. */
function niceStep(max: number) {
  const raw = Math.max(1, max) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
}
/** A column with a rounded top and a square foot on the baseline. */
function column(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Rent received and expenses, month by month. Hover, tap or use the arrow keys to read a month.
 * `partial` is the month still running: its columns are paler with a dashed edge, the legend says
 * why, and its readout says the figures are so far.
 */
export function MonthChart({ months, partial }: { months: MonthStats[]; partial?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = months.length;
  const top = Math.max(0, ...months.flatMap((m) => [m.collected, m.expenses]));
  const step = niceStep(top);
  const yMax = step * Math.max(1, Math.ceil(top / step));
  const ticks = Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step);
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = n > 0 ? plotW / n : 0;
  // Two columns with a 2px gap; never wider than 24px, the rest of the slot is air.
  const bar = Math.max(2, Math.min(24, (band - 2) / 2 - 3));
  const y = (v: number) => PAD.top + plotH * (1 - v / yMax);
  const base = PAD.top + plotH;
  const at = (px: number) => Math.min(n - 1, Math.max(0, Math.floor((px - PAD.left) / (band || 1))));
  const TIP_W = 168;
  const mid = hover == null ? 0 : PAD.left + band * (hover + 0.5);
  const tipLeft = hover == null ? 0 : mid + bar + 10 + TIP_W <= width ? mid + bar + 10 : Math.max(0, mid - bar - 10 - TIP_W);
  const showLabel = (i: number) => band >= 34 || i % 2 === (n - 1) % 2;
  const h = hover == null ? null : months[hover];

  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-2">
        {MONEY_SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} aria-hidden />
            {s.label}
          </li>
        ))}
        {months.some((m) => m.month === partial) && (
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px] border border-dashed border-muted-2" aria-hidden />
            {letter(partial!)} so far
          </li>
        )}
      </ul>
      <div
        ref={box}
        tabIndex={0}
        aria-label="Rent received and expenses each month. Use the left and right arrow keys to read each month."
        className="relative rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
        style={{ height: HEIGHT }}
        onPointerMove={(e) => setHover(at(e.clientX - e.currentTarget.getBoundingClientRect().left))}
        onPointerDown={(e) => setHover(at(e.clientX - e.currentTarget.getBoundingClientRect().left))}
        onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}
        onFocus={() => setHover((v) => v ?? n - 1)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover((v) => Math.max(0, (v ?? n - 1) - 1));
          else if (e.key === "ArrowRight") setHover((v) => Math.min(n - 1, (v ?? n - 1) + 1));
          else if (e.key === "Escape") setHover(null);
          else return;
          e.preventDefault();
        }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden>
            {ticks.map((t) => (
              <g key={t}>
                {t > 0 && <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />}
                <text x={PAD.left - 7} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-2 text-[11px] tabular-nums">{rupeesShort(t)}</text>
              </g>
            ))}
            {hover != null && <rect x={PAD.left + band * hover} y={PAD.top} width={band} height={plotH} fill="rgb(30 27 31 / 0.05)" rx={6} />}
            {months.map((m, i) => {
              const x0 = PAD.left + band * (i + 0.5) - bar - 1;
              return (
                <g key={m.month} opacity={hover == null || hover === i ? 1 : 0.55}>
                  {MONEY_SERIES.map((s, k) => {
                    const v = m[s.key];
                    if (v <= 0) return null;
                    const d = column(x0 + k * (bar + 2), y(v), bar, base - y(v));
                    // The month still running is not a drop: paler, with a dashed edge.
                    return m.month === partial ? <path key={s.key} d={d} fill={s.color} fillOpacity={0.35} stroke={s.color} strokeWidth={1} strokeDasharray="3 2" /> : <path key={s.key} d={d} fill={s.color} />;
                  })}
                </g>
              );
            })}
            <line x1={PAD.left} x2={PAD.left + plotW} y1={base} y2={base} stroke={BASE} strokeWidth={1} />
            {months.map((m, i) =>
              showLabel(i) ? (
                <text key={m.month} x={PAD.left + band * (i + 0.5)} y={HEIGHT - 7} textAnchor="middle" className={`text-[11px] ${i === hover ? "fill-ink font-bold" : "fill-muted-2"}`}>
                  {letter(m.month)}
                </text>
              ) : null,
            )}
          </svg>
        )}
        {h && (
          <div className="admin-float pointer-events-none absolute top-1 rounded-lg px-3 py-2 text-xs leading-tight" style={{ left: tipLeft, width: TIP_W }}>
            <p className="mb-1 text-muted-2">{monthShort(h.month)}{h.month === partial ? ", so far" : ""}</p>
            {MONEY_SERIES.map((s) => (
              <p key={s.key} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-2">
                  <span className="h-0.5 w-3 rounded-full" style={{ background: s.color }} aria-hidden />
                  {s.label}
                </span>
                <span className="text-sm font-bold tabular-nums text-ink">{rupees(h[s.key])}</span>
              </p>
            ))}
            <p className="mt-1 flex items-center justify-between gap-2 border-t border-ink/10 pt-1">
              <span className="text-muted-2">{h.profit < 0 ? "Loss" : "Profit"}</span>
              <span className="text-sm font-bold tabular-nums text-ink">{rupees(Math.abs(h.profit))}</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
