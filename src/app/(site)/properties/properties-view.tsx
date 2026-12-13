"use client";

import { ChevronLeft, SearchX, SlidersHorizontal, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PropertyCard } from "@/components/property/property-card";
import { useCatalog } from "@/hooks/use-catalog";
import { useCity } from "@/hooks/use-city";
import { activeChips, FiltersPanel, resetFilters } from "@/components/search/filters-panel";
import { ListingSearch } from "@/components/search/listing-search";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, ErrorNote } from "@/components/ui/primitives";
import { PropertyGridSkeleton, ResultsPageSkeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { useToast } from "@/hooks/use-toast";
import { cx } from "@/lib/client/cx";
import type { SearchResponse } from "@/types/api";
import {
  activeFilterCount,
  parseFilters,
  searchHeading,
  serializeFilters,
  SORT_LABEL,
  SORTS,
  type SearchFilters,
  type SearchSort,
} from "@/lib/domain/search";

/** First page of results rendered on the server, keyed by the search it answers. */
export interface InitialResults {
  key: string;
  data: SearchResponse;
}

/** 04 Filters · 05 Search results · W2 Web results + filters */
function ResultsView({ initial }: { initial: InitialResults | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const { city } = useCity();
  const { cities } = useCatalog();
  const filters = parseFilters(params, city);
  const cityInfo = cities.find((c) => c.label === filters.city);
  const areas = [...(cityInfo?.localities ?? []), ...(cityInfo?.popular ?? [])];
  const key = serializeFilters(filters).toString();

  // Results are stored with the search they belong to; a different search shows the loader.
  const [result, setResult] = useState<InitialResults | null>(initial);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [sheet, setSheet] = useState<SearchFilters | null>(null);
  // The filters sheet slides away before it unmounts.
  const [sheetClosing, setSheetClosing] = useState(false);
  const closeSheet = () => {
    setSheetClosing(true);
    setTimeout(() => {
      setSheet(null);
      setSheetClosing(false);
    }, 200);
  };
  const data = result?.key === key ? result.data : null;
  const error = failed?.key === key ? failed.message : null;

  useEffect(() => {
    if (result?.key === key) return; // already have it (e.g. rendered on the server)
    let cancelled = false;
    api
      .search(parseFilters(new URLSearchParams(key), city))
      .then((r) => !cancelled && setResult({ key, data: r }))
      .catch((e) => !cancelled && setFailed({ key, message: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [key, city, result?.key]);

  const toast = useToast();
  const [locating, setLocating] = useState(false);
  const apply = (f: SearchFilters) => router.replace(`/properties?${serializeFilters(f)}`, { scroll: false });

  /** "Nearest first" needs the seeker's position; ask once, then sort on the server. */
  const sortBy = (sort: SearchSort) => {
    if (sort !== "distance") return apply({ ...filters, sort, page: 1 });
    if (!navigator.geolocation) return toast("Location isn't available on this device.", "error");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        apply({ ...filters, sort, userLat: coords.latitude, userLng: coords.longitude, page: 1 });
      },
      () => {
        setLocating(false);
        toast("Allow location access to sort by distance.", "error");
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };
  const chips = activeChips(filters, apply);
  const count = activeFilterCount(filters);

  return (
    <div className="container-page grid gap-8 py-6 md:py-8 lg:grid-cols-[264px_1fr]">
      {/* Web sidebar */}
      <aside className="hidden self-start rounded-[20px] border border-line lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white px-4 pt-4 pb-2.5">
          <span className="text-base font-extrabold">Filters</span>
          <button type="button" className="text-[13px] font-bold text-brand hover:text-brand-dark" onClick={() => apply(resetFilters(filters))}>
            Reset
          </button>
        </div>
        <div className="px-4 pt-3 pb-4">
          <FiltersPanel filters={filters} onChange={apply} variant="list" />
        </div>
      </aside>

      <section className="flex min-w-0 flex-col gap-5">
        {/* Desktop search lives in the page, not the header (phones have the bar below). */}
        <div className="hidden md:block">
          <ListingSearch />
        </div>

        <div className="flex items-center gap-3 md:hidden">
          <Link
            href="/search"
            aria-label="Back to search"
            className="flex size-11 shrink-0 items-center justify-center rounded-[14px] border-[1.5px] border-line text-ink"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </Link>
          <Link
            href={`/search${filters.q ? `?q=${encodeURIComponent(filters.q)}` : ""}`}
            className="flex h-11 flex-1 items-center rounded-[14px] bg-surface px-4 text-sm font-bold text-ink"
          >
            {filters.q || `Anywhere in ${filters.city}`}
          </Link>
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
          <button
            type="button"
            onClick={() => setSheet(filters)}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-bold text-white lg:hidden"
          >
            <SlidersHorizontal aria-hidden className="size-3.5" />
            Filters{count ? ` · ${count}` : ""}
          </button>
          {!filters.womenFirst && (
            <button
              type="button"
              onClick={() => apply({ ...filters, womenFirst: true, page: 1 })}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border-[1.5px] border-tag-line bg-white px-3 text-xs font-bold text-tag-dark hover:bg-tag-bg lg:hidden"
            >
              <Sparkles aria-hidden className="size-3.5" />
              Women-First
            </button>
          )}
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={c.remove}
              aria-label={`Remove filter ${c.label}`}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-tag-bg px-3 text-xs font-semibold text-tag-dark hover:bg-tag-bg-hover"
            >
              {c.label}
              <X aria-hidden className="size-3" />
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-[22px] leading-tight font-extrabold tracking-tight md:text-[28px]">{searchHeading(filters, areas)}</h1>
            <p aria-live="polite" className="min-h-5 text-sm font-semibold text-muted-foreground">
              {data ? `${data.total} ${data.total === 1 ? "place" : "places"} found` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="sort" className="text-muted-foreground">Sort</Label>
            <Select value={filters.sort} onValueChange={(v) => sortBy(v as SearchSort)} disabled={locating}>
              <SelectTrigger id="sort" size="sm" className="min-w-40 text-[13px]" aria-busy={locating}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {SORTS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {SORT_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {error ? (
          <ErrorNote>{error}</ErrorNote>
        ) : !data ? (
          <PropertyGridSkeleton />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={<SearchX className="size-7" />}
            title="No places match yet"
            body="Try removing a filter or searching a nearby locality. New listings go live every day."
            action={
              <Button variant="outline" size="sm" onClick={() => apply(resetFilters(filters))}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-5">
              {/* Results arrive as a list: a short stagger, capped so the last card waits under 0.25s. */}
              {data.items.map((p, i) => (
                <div
                  key={p.id}
                  className="animate-in fade-in-0 slide-in-from-bottom-3 fill-mode-backwards duration-500 ease-emphasized motion-reduce:slide-in-from-bottom-0"
                  style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                >
                  <PropertyCard p={p} />
                </div>
              ))}
            </div>
            {data.pageCount > 1 && (
              <nav aria-label="Pages" className="flex flex-wrap items-center justify-center gap-2 pt-4">
                {Array.from({ length: data.pageCount }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-current={n === data.page ? "page" : undefined}
                    onClick={() => apply({ ...filters, page: n })}
                    className={cx(
                      "size-11 rounded-xl text-sm font-bold",
                      n === data.page ? "bg-brand text-white" : "border-[1.5px] border-line text-ink hover:border-line-2",
                    )}
                  >
                    {n}
                  </button>
                ))}
                {data.page < data.pageCount && (
                  <Button variant="neutral" size="sm" className="h-11" onClick={() => apply({ ...filters, page: data.page + 1 })}>
                    Next
                  </Button>
                )}
              </nav>
            )}
          </>
        )}
      </section>

      {/* 04 · Mobile filters sheet */}
      {sheet && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="filters-title"
          data-closing={sheetClosing || undefined}
          className="fixed inset-0 z-[60] flex flex-col bg-white animate-in fade-in-0 slide-in-from-bottom-6 duration-[380ms] ease-emphasized data-closing:animate-out data-closing:fade-out-0 data-closing:slide-out-to-bottom-4 data-closing:duration-200 data-closing:ease-exit data-closing:fill-mode-forwards motion-reduce:slide-in-from-bottom-0 motion-reduce:data-closing:slide-out-to-bottom-0 lg:hidden"
        >
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <button type="button" aria-label="Close filters" onClick={closeSheet} className="press flex size-11 items-center justify-center rounded-[14px] border-[1.5px] border-line">
              <X aria-hidden className="size-5" />
            </button>
            <span id="filters-title" className="text-lg font-extrabold">
              Filters
            </span>
            <button type="button" className="h-11 px-2 text-sm font-bold text-brand" onClick={() => setSheet(resetFilters(sheet))}>
              Reset
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 py-6">
            <FiltersPanel filters={sheet} onChange={setSheet} variant="chips" />
          </div>
          <div className="border-t border-line px-5 pt-3.5 pb-6">
            <Button
              size="lg"
              block
              onClick={() => {
                apply(sheet);
                closeSheet();
              }}
            >
              Show properties
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PropertiesView({ initial }: { initial: InitialResults | null }) {
  return (
    <Suspense fallback={<ResultsPageSkeleton />}>
      <ResultsView initial={initial} />
    </Suspense>
  );
}
