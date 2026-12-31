"use client";

import { BadgeCheck, ChevronDown } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { InfoTip } from "@/components/ui/info-tip";
import { FactorBar, StarIcon, StarRow } from "@/components/ui/primitives";
import { MIN_RATINGS_TO_SHOW, RATING_FACTOR_LABEL, RATING_RELATION_LABEL } from "@/lib/domain/catalog";
import { formatDate } from "@/lib/domain/format";
import type { RatingItem, RatingsResponse } from "@/types/api";
import { RATING_FACTORS } from "@/lib/domain/types";

const SHORT: Record<string, string> = { property: "Property", owner: "Owner", environment: "Environment", value: "Value", food: "Food" };

function breakdown(r: RatingItem) {
  return RATING_FACTORS.filter((f) => r.scores[f] != null)
    .map((f) => `${SHORT[f]} ${r.scores[f]}`)
    .join(" · ");
}

/** Shown on ratings the Worker marked `verified` (a stay of a month or more with rent paid). */
export function VerifiedTenantBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 align-middle text-[11px] font-extrabold whitespace-nowrap text-ok">
      <BadgeCheck aria-hidden className="size-3.5" /> Verified tenant
    </span>
  );
}

/** Reviews shown at first, and how many more each "Show more" adds. */
const REVIEWS_STEP = 10;

/** When the review was written, or last changed (a rating can be edited any time). */
function reviewedOn(r: RatingItem): { iso: string; text: string } | null {
  const iso = r.updatedAt || r.createdAt;
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? { iso, text: formatDate(d) } : null;
}

/** Combined rating, factor bars and reviews (06 / W3). */
export function RatingsSection({
  ratings,
  foodServed,
  onRate,
}: {
  ratings: RatingsResponse;
  foodServed: boolean;
  onRate: () => void;
}) {
  const hasScore = ratings.count >= MIN_RATINGS_TO_SHOW && ratings.average != null;
  const [shown, setShown] = useState(REVIEWS_STEP);
  const more = ratings.items.length - shown;
  return (
    <section id="ratings" className="flex scroll-mt-24 flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-1 text-base font-extrabold">
          Overall rating
          <InfoTip label="Who can rate">
            Only people who contacted the owner through EasyStay, or lived here, can rate: one rating each, editable anytime. A verified tenant
            stayed a month or more with rent paid, and their rating counts double. <Link href="/help#ratings">How ratings work</Link>
          </InfoTip>
        </h3>
        <button type="button" onClick={onRate} className="text-sm font-bold text-brand hover:text-brand-dark">
          Rate this property
        </button>
      </div>

      <div className="grid gap-6 rounded-[20px] bg-surface p-5 sm:grid-cols-[160px_1fr] md:p-6">
        <div className="flex flex-col items-start gap-1.5">
          {hasScore ? (
            <>
              <span className="text-[44px] leading-none font-extrabold">{ratings.average!.toFixed(1)}</span>
              <StarRow value={ratings.average!} />
              <span className="text-xs font-semibold text-muted-foreground">
                {ratings.count} {ratings.count === 1 ? "rating" : "ratings"}
              </span>
            </>
          ) : (
            <>
              <span className="rounded-lg bg-ok-bg px-2.5 py-1 text-sm font-extrabold text-ok">New</span>
              <span className="text-xs font-semibold text-muted-foreground">
                {ratings.count === 0 ? "No ratings yet." : `${ratings.count} of ${MIN_RATINGS_TO_SHOW} ratings needed to show a score.`}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-col justify-center gap-3">
          {RATING_FACTORS.filter((f) => f !== "food" || foodServed).map((f) => (
            <FactorBar key={f} label={RATING_FACTOR_LABEL[f]} value={hasScore ? ratings.factors[f] : null} />
          ))}
        </div>
      </div>

      {ratings.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {ratings.items.slice(0, shown).map((r) => {
            const on = reviewedOn(r);
            return (
            <li key={r.id} className="flex flex-col gap-1.5 py-4">
              <div className="flex items-center justify-between gap-3">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold">
                  <span>
                    {r.authorName} <span className="font-semibold text-muted-foreground">· {RATING_RELATION_LABEL[r.relation]}</span>
                  </span>
                  {r.verified && <VerifiedTenantBadge />}
                </span>
                <span className="flex items-center gap-1 text-[13px] font-extrabold">
                  <StarIcon />
                  {r.combined.toFixed(1)}
                </span>
              </div>
              <span className="text-xs font-semibold text-muted-foreground">
                {on && (
                  <>
                    <time dateTime={on.iso}>{on.text}</time> ·{" "}
                  </>
                )}
                {breakdown(r)}
              </span>
              {r.review && <p className="text-sm leading-relaxed text-muted-2">{r.review}</p>}
            </li>
            );
          })}
        </ul>
      )}
      {more > 0 && (
        <button
          type="button"
          onClick={() => setShown((n) => n + REVIEWS_STEP)}
          className="inline-flex h-11 items-center gap-1.5 self-start rounded-xl border-[1.5px] border-line px-4 text-sm font-bold hover:border-input"
        >
          Show {Math.min(more, REVIEWS_STEP)} more {Math.min(more, REVIEWS_STEP) === 1 ? "review" : "reviews"}
          <ChevronDown aria-hidden className="size-4" />
        </button>
      )}
    </section>
  );
}
