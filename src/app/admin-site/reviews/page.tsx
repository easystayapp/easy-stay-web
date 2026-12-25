"use client";

import { BadgeCheck, Star } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo } from "react";
import { SuperDelete } from "@/components/admin/team/super-delete";
import { EmptyState, ErrorCallout, ListSkeleton, PageHeader, Pager, Pill, Segmented, field, usePaged, useAdminGet, useUrlParam } from "@/components/admin/ui";
import { RATING_RELATION_LABEL } from "@/lib/domain/catalog";
import type { RatingRelation } from "@/lib/domain/types";
import type { AdminReview, AdminReviews } from "@/types/api";

const enc = encodeURIComponent;
const when = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const FILTERS = [
  ["all", "All"],
  ["low", "2 stars or less"],
  ["text", "With a written review"],
] as const;
type Filter = (typeof FILTERS)[number][0];

function Review({ r, canDelete, onDeleted }: { r: AdminReview; canDelete: boolean; onDeleted: () => void }) {
  const low = r.combined <= 2;
  return (
    <li className="admin-card rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-ink">
            {r.listingName ? (
              <Link href={`/listings?id=${enc(r.propertyId)}`}>{r.listingName}</Link>
            ) : (
              <span className="text-muted-2">A listing that no longer exists</span>
            )}
            {r.city && <span className="font-medium text-muted-2"> · {r.city}</span>}
          </p>
          <p className="mt-0.5 text-sm text-muted-2">
            By <Link href={`/users?uid=${enc(r.userId)}`} className="font-semibold">{r.authorName || "Someone"}</Link> · {RATING_RELATION_LABEL[r.relation as RatingRelation] ?? r.relation} · {when(r.at)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {r.verified && (
            <Pill tone="green">
              <BadgeCheck className="size-3.5" aria-hidden /> Verified tenant
            </Pill>
          )}
          <Pill tone={low ? "red" : "gray"}>
            <Star className="size-3.5" aria-hidden /> {r.combined.toFixed(1)}
            <span className="sr-only"> out of 5</span>
          </Pill>
        </div>
      </div>
      {r.review ? <p className="mt-3 max-w-[80ch] text-sm whitespace-pre-line text-ink">{r.review}</p> : <p className="mt-3 text-sm text-muted-2">Stars only, nothing written.</p>}
      {canDelete && <SuperDelete path={`/reviews/${enc(r.propertyId)}/${enc(r.userId)}`} what="this review" onDone={onDeleted} />}
    </li>
  );
}

function Reviews() {
  const propertyId = useSearchParams().get("propertyId");
  const { data, error, loading, reload } = useAdminGet<AdminReviews>(propertyId ? `/reviews?propertyId=${enc(propertyId)}` : "/reviews");
  // In the address, so coming back from a listing or a person restores the view.
  const [filter, setFilter] = useUrlParam<Filter>("show", "all");
  const [q, setQ] = useUrlParam<string>("q", "");
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (r) =>
        (filter === "all" || (filter === "low" ? r.combined <= 2 : !!r.review)) &&
        (!needle || [r.listingName, r.authorName, r.review, r.city].some((v) => v?.toLowerCase().includes(needle))),
    );
  }, [data, filter, q]);
  const paged = usePaged(rows, `${filter}:${q}:${propertyId ?? ""}`, 20);
  return (
    <>
      <PageHeader
        title="Ratings & reviews"
        description={propertyId ? "Every review of one listing." : "The latest reviews across EasyStay, newest first. A super admin can remove one that is abusive, fake or about the wrong place."}
      />
      {propertyId && (
        <p className="mb-3 text-sm">
          <Link href="/reviews" className="font-bold">Show reviews of every listing</Link>
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented label="Show" options={FILTERS} value={FILTERS.some(([f]) => f === filter) ? filter : "all"} onChange={setFilter} />
        <input className={`${field} max-w-xs`} type="search" placeholder="Search listing, person or words" aria-label="Search reviews" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorCallout onRetry={() => void reload()}>Couldn’t load the reviews: {error}</ErrorCallout>}
      {loading && !data ? (
        <ListSkeleton rows={4} />
      ) : (
        data &&
        (rows.length === 0 ? (
          <EmptyState title={data.items.length ? "No review matches" : "No reviews yet"}>{data.items.length ? "Try another filter or search." : "Reviews appear here as tenants and visitors rate listings."}</EmptyState>
        ) : (
          <section>
            <ul className="space-y-3">
              {paged.rows.map((r) => (
                <Review key={`${r.propertyId}_${r.userId}`} r={r} canDelete={data.canDelete} onDeleted={() => void reload()} />
              ))}
            </ul>
            <Pager page={paged.page} pages={paged.pages} size={20} total={rows.length} setPage={paged.setPage} />
            {data.capped && <p className="mt-3 text-xs text-muted-2">Showing the latest {data.items.length}. Open a listing’s reviews to see older ones.</p>}
          </section>
        ))
      )}
    </>
  );
}

export default function ReviewsPage() {
  // The listing filter is read from the URL, which isn't known while the page is prerendered.
  return (
    <Suspense fallback={<ListSkeleton rows={4} />}>
      <Reviews />
    </Suspense>
  );
}
