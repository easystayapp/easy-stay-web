"use client";

import { CalendarCheck, CircleHelp, DoorOpen, Flag, Hourglass, KeyRound, type LucideIcon, UserRoundPlus, UsersRound, Building2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { CardHead } from "@/components/admin/ui";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AdminTrendDay, Count } from "@/types/api";
import { fmtCount } from "./format";

type Key = Exclude<keyof AdminTrendDay, "day">;
type Bucket = "day" | "week";

/**
 * Fixed order and colours. The grid is four across, so every pair of cards that
 * touch, side by side or one above the other, was checked for colour-blind
 * separation on the white card. Each card is also named, so colour is never the
 * only cue.
 */
const SERIES: { key: Key; label: string; about: string; color: string; icon: LucideIcon }[] = [
  {
    key: "listingsPosted",
    label: "Listings posted",
    about: "Listings that went live each day. A repost counts again on the day it went back up.",
    color: "#d62843",
    icon: Building2,
  },
  {
    key: "tenantsAdded",
    label: "Tenants added",
    about: "Tenants owners added in the app each day, counted by the day they were added, whatever the move-in date.",
    color: "#6d3fc0",
    icon: UsersRound,
  },
  {
    key: "ownerRequests",
    label: "Owner requests",
    about: "People who asked to list as an owner each day. It still counts after you approve them; a request they withdrew drops out.",
    color: "#008a17",
    icon: UserRoundPlus,
  },
  {
    key: "movedIn",
    label: "Moved in",
    about: "Tenants who moved in each day, by the move-in date the owner entered. A tenant added later with an earlier date shows on that earlier day.",
    color: "#c2367a",
    icon: KeyRound,
  },
  {
    key: "movedOut",
    label: "Moved out",
    about: "Tenants who left each day, by the leaving date the owner recorded.",
    color: "#0284c7",
    icon: DoorOpen,
  },
  {
    key: "visitsBooked",
    label: "Visits booked",
    about: "Visits people asked to make each day, counted on the day they booked, whether or not the owner accepted.",
    color: "#e8590c",
    icon: CalendarCheck,
  },
  {
    key: "listingsExpired",
    label: "Listings expiring",
    about: "Listings whose end date fell on each day. Today counts the ones ending later today too. A listing renewed in time moves to its new date.",
    color: "#4c6ef5",
    icon: Hourglass,
  },
  {
    key: "reportsFiled",
    label: "Reports filed",
    about: "Reports people sent about listings each day, open or already handled.",
    color: "#5c940d",
    icon: Flag,
  },
];

const HEIGHT = 152;
const PAD = { top: 8, right: 8, bottom: 28, left: 30 };
const FRAME = "rgb(30 27 31 / 0.12)";
const GRID = "rgb(30 27 31 / 0.07)";

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
/** "05/12" for a "YYYY-MM-DD" India day. */
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const longDay = (day: string) =>
  utc(day).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
const chipDay = (day: string) =>
  utc(day).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/** A clean step so the axis shows at most four gaps: 1, 2, 5, 10, 20, 50… */
function niceStep(max: number) {
  const raw = Math.max(1, max) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  return Math.max(1, step);
}

/** "5–11 Dec" for the week starting on a "YYYY-MM-DD" India day. */
const weekSpan = (day: string) => {
  const end = new Date(utc(day).getTime() + 6 * 86_400_000).toISOString().slice(0, 10);
  const startText = utc(day).toLocaleDateString("en-IN", { day: "numeric", ...(day.slice(5, 7) === end.slice(5, 7) ? {} : { month: "short" }), timeZone: "UTC" });
  return `${startText}–${utc(end).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}`;
};

/** The explanations are written per day; a weekly chart says week. */
const perBucket = (about: string, bucket: Bucket) => (bucket === "day" ? about : about.replace("on each day", "in each week").replace("each day", "each week"));

const total = (values: Count[]) => (values.some((v) => v == null) ? null : values.reduce<number>((a, v) => a + (v ?? 0), 0));

type Pt = [number, number];

const at = (p: Pt) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

/**
 * A smooth curve through the points that never overshoots them (monotone cubic,
 * Fritsch–Carlson), so a day with no activity never dips below zero. It comes as its
 * pieces, one for each gap between two points, so the last gap can be drawn on its own.
 */
function curves(pts: Pt[]) {
  if (pts.length < 2) return [];
  const n = pts.length;
  const dx = pts.slice(1).map((p, i) => p[0] - pts[i][0]);
  const s = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / dx[i]);
  const m = pts.map((_, i) => {
    if (i === 0) return s[0];
    if (i === n - 1) return s[n - 2];
    if (s[i - 1] * s[i] <= 0) return 0;
    return (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / s[i - 1] + (dx[i] + 2 * dx[i - 1]) / s[i]);
  });
  return dx.map((gap, i) => {
    const h = (gap / 3) * 0.8; // a little under the usual third keeps the bends gentle
    return `C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + m[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - m[i + 1] * h).toFixed(1)} ${at(pts[i + 1])}`;
  });
}

/**
 * The overview's period (7, 28 or 90 days), one small chart per measure, each with the period's
 * total. Up to 28 days there is a point a day; 90 days is drawn as 13 weekly points.
 */
export function TrendChart({ trend, days, bucket }: { trend: AdminTrendDay[]; days: number; bucket: Bucket }) {
  const period = bucket === "week" ? `${trend.length} weeks` : `${days} days`;
  return (
    <section className="mb-6" aria-labelledby="trend-title">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="trend-title" className="text-base font-bold">
          Last {days} days{bucket === "week" && <span className="font-normal text-muted-2"> · by week</span>}
        </h2>
        <p className="text-xs text-muted-2">
          {bucket === "week"
            ? `New each week, in India time, over the last ${period}. The latest week ends today and is still counting.`
            : "New each day, in India time. Today is still counting."}
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {SERIES.map((s) => (
          <MiniTrend
            key={s.key}
            label={s.label}
            about={perBucket(s.about, bucket)}
            color={s.color}
            icon={s.icon}
            bucket={bucket}
            period={period}
            days={trend.map((d) => d.day)}
            values={trend.map((d) => d[s.key])}
          />
        ))}
      </div>
    </section>
  );
}

function MiniTrend({
  label,
  about,
  color,
  icon,
  bucket,
  period,
  days,
  values,
}: {
  label: string;
  about: string;
  color: string;
  icon: LucideIcon;
  bucket: Bucket;
  /** What the total covers: "28 days", "13 weeks". */
  period: string;
  days: string[];
  values: Count[];
}) {
  const box = useRef<HTMLDivElement>(null);
  // useId can contain characters a url(#…) reference does not accept.
  const fade = `fade${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = values.length;
  const top = Math.max(0, ...values.map((v) => v ?? 0));
  const step = niceStep(top);
  // Headroom above the busiest day, so a peak never touches the frame.
  const yMax = step * Math.max(1, Math.ceil((top * 1.1) / step));
  const ticks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = n > 1 ? plotW / (n - 1) : plotW;
  const x = (i: number) => PAD.left + (n > 1 ? i * band : plotW / 2);
  const y = (v: number) => PAD.top + plotH * (1 - v / yMax);
  const base = PAD.top + plotH;

  // A day that couldn't be counted breaks the line into runs.
  const runs: Pt[][] = [];
  values.forEach((v, i) => {
    if (v == null) return;
    if (i === 0 || values[i - 1] == null) runs.push([]);
    runs[runs.length - 1].push([x(i), y(v)]);
  });

  const nearest = (px: number) => Math.min(n - 1, Math.max(0, Math.round((px - PAD.left) / (band || 1))));
  const TIP_W = 104;
  const tipLeft = hover == null ? 0 : x(hover) + 10 + TIP_W <= width ? x(hover) + 10 : Math.max(PAD.left, x(hover) - 10 - TIP_W);
  // Labels at least ~44px apart, counted back from the newest point so it always has one.
  const every = Math.max(1, Math.ceil(44 / (band || 1)));
  const showLabel = (i: number) => (n - 1 - i) % every === 0;
  const sum = total(values);
  const tip = (day: string) => (bucket === "week" ? weekSpan(day) : chipDay(day));
  const rowName = (day: string) => (bucket === "week" ? `Week of ${weekSpan(day)}` : longDay(day));

  return (
    <div className="admin-card min-w-0 rounded-2xl">
      <CardHead
        as="h3"
        icon={icon}
        tint={color}
        title={label}
        right={
          <Popover>
            <PopoverTrigger
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-2 hover:bg-blush hover:text-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              title={`About ${label.toLowerCase()}`}
            >
              <CircleHelp className="size-4" aria-hidden />
              <span className="sr-only">About {label.toLowerCase()}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 gap-1 p-3.5">
              <p className="font-semibold text-ink">{label}</p>
              <p className="text-muted-2">{about}</p>
            </PopoverContent>
          </Popover>
        }
      />
      <div className="px-4 pt-3 pb-4">
        {/* The count and what it covers read together: "2 in 28 days". */}
        <p className="mb-2 flex items-baseline gap-1.5">
          <span className="text-[1.625rem] leading-tight font-bold tracking-tight tabular-nums text-ink">{fmtCount(sum)}</span>
          <span className="text-sm text-muted-2">in {period}</span>
        </p>

        <div
          ref={box}
          tabIndex={0}
          role="group"
          aria-label={`${label} each ${bucket}. Use the left and right arrow keys to read each ${bucket}.`}
          className="relative rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
          style={{ height: HEIGHT }}
          onPointerMove={(e) => setHover(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))}
          onPointerDown={(e) => setHover(nearest(e.clientX - e.currentTarget.getBoundingClientRect().left))}
          onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}
          onFocus={() => setHover((h) => h ?? n - 1)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n - 1) - 1));
            else if (e.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? n - 1) + 1));
            else if (e.key === "Escape") setHover(null);
            else return;
            e.preventDefault();
          }}
        >
          {width > 0 && (
            <svg width={width} height={HEIGHT} className="block overflow-visible" aria-hidden>
              <defs>
                <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>

              {ticks.map((t) => (
                <g key={t}>
                  {t > 0 && t < yMax && <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />}
                  <text x={PAD.left - 7} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-2 text-[11px] tabular-nums">
                    {fmtCount(t)}
                  </text>
                </g>
              ))}
              {days.map((d, i) =>
                i > 0 && i < n - 1 && showLabel(i) ? <line key={d} x1={x(i)} x2={x(i)} y1={PAD.top} y2={base} stroke={GRID} strokeWidth={1} /> : null,
              )}
              <rect x={PAD.left + 0.5} y={PAD.top + 0.5} width={Math.max(0, plotW - 1)} height={plotH - 1} fill="none" stroke={FRAME} strokeWidth={1} />

              {runs.map((run, r) => {
                const gaps = curves(run);
                const last = run[run.length - 1];
                // The newest point is still counting: the stretch that reaches it is dashed over a
                // fainter fill and ends in a hollow dot, so it does not read as a finished figure.
                const open = r === runs.length - 1 && values[n - 1] != null;
                const done = open ? gaps.slice(0, -1) : gaps;
                const from = run[Math.max(0, run.length - 2)];
                const settled = open ? from : last;
                const line = `M${at(run[0])}${done.join("")}`;
                return (
                  <g key={run[0][0]}>
                    {done.length > 0 && <path d={`${line}L${settled[0].toFixed(1)},${base}L${run[0][0].toFixed(1)},${base}Z`} fill={`url(#${fade})`} />}
                    <path d={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
                    {open && gaps.length > 0 && (
                      <>
                        <path d={`M${at(from)}${gaps[gaps.length - 1]}L${last[0].toFixed(1)},${base}L${from[0].toFixed(1)},${base}Z`} fill={`url(#${fade})`} opacity={0.4} />
                        <path d={`M${at(from)}${gaps[gaps.length - 1]}`} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray="3 3" />
                      </>
                    )}
                    {open && <circle cx={last[0]} cy={last[1]} r={3} fill="white" stroke={color} strokeWidth={1.5} />}
                  </g>
                );
              })}

              {hover != null && <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={base} stroke="rgb(30 27 31 / 0.25)" strokeWidth={1} />}
              {hover != null && values[hover] != null && <circle cx={x(hover)} cy={y(values[hover]!)} r={4} fill={color} stroke="white" strokeWidth={2} />}

              {days.map((d, i) =>
                showLabel(i) ? (
                  <text
                    key={d}
                    x={x(i)}
                    y={HEIGHT - 6}
                    textAnchor="middle"
                    className={`text-[11px] tabular-nums ${i === hover ? "fill-ink font-bold" : "fill-muted-2"}`}
                  >
                    {shortDay(d)}
                  </text>
                ) : null,
              )}
            </svg>
          )}

          {hover != null && (
            <div
              className="admin-float pointer-events-none absolute top-2 rounded-lg px-2.5 py-1.5 text-xs leading-tight"
              style={{ left: tipLeft, width: TIP_W }}
            >
              <p className="text-muted-2">{tip(days[hover])}</p>
              <p className="text-sm font-bold tabular-nums text-ink">
                {fmtCount(values[hover])}
                {hover === n - 1 && values[hover] != null && <span className="ml-1 text-xs font-normal text-muted-2">so far</span>}
              </p>
            </div>
          )}
        </div>

        {/* On the wrapper, not the table: a table ignores the 1px width and would widen the page. */}
        <div className="sr-only">
          <table>
            <caption>
              {label} each {bucket} for the last {period}
            </caption>
            <tbody>
              {days.map((d, i) => (
                <tr key={d}>
                  <th scope="row">{rowName(d)}{i === n - 1 ? ", so far" : ""}</th>
                  <td>{fmtCount(values[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
