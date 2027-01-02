"use client";

import { ChevronLeft, Search, SearchX, SlidersHorizontal, Sparkles, X } from "lucide-react";
import Link from "@/components/ui/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { PropertyCard } from "@/components/property/property-card";
import { useCatalog } from "@/hooks/use-catalog";
import { useBack } from "@/hooks/use-back";
import { useCity } from "@/hooks/use-city";
import { AppDialog } from "@/components/ui/app-dialog";
import { activeChips, FiltersPanel, resetFilters } from "@/components/search/filters-panel";
import { ListingSearch } from "@/components/search/listing-search";
import { Button, ButtonLink } from "@/components/ui/button";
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
import { pageWindow } from "./pager";

/** First page of results rendered on the server, keyed by the search it answers. */
export interface InitialResults {
  key: string;
  data: SearchResponse;
}

/** 04 Filters · 05 Search results · W2 Web results + filters */
/**
 * `serverCity` is the city the server answered for when the link names none: the visitor's
 * chosen city (from its cookie) or the default one. It is used until this device's own memory
 * of the city has been read, so the first render matches the HTML and asks for nothing again.
 */
function ResultsView({ initial, serverCity }: { initial: InitialResults | null; serverCity: string | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const { city: savedCity, ready: cityReady } = useCity();
  const city = cityReady ? savedCity : (serverCity ?? savedCity);
  const back = useBack("/");
  const heading = useRef<HTMLDivElement>(null);
  const { cities } = useCatalog();
  /** The search in the address, which the results on screen answer. */
  const search = parseFilters(params, city);
  // A changed filter shows as chosen at once, and the next change builds on it, while its results are on the way.
  const [pending, startTransition] = useTransition();
  const [filters, showFilters] = useOptimistic(search);
  const cityInfo = cities.find((c) => c.label === search.city);
  const areas = [...(cityInfo?.localities ?? []), ...(cityInfo?.popular ?? [])];
  const key = serializeFilters(search).toString();

  // The server answers every search in the address (a filter, a page, Back), so there is normally
  // nothing to ask for here. The browser asks only when that answer is missing (the server's read
  // failed) or is for another city than the one this device remembers.
  const [own, setOwn] = useState<InitialResults | null>(null);
  const served = initial?.key === key;
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  // The phone's filters sheet edits a copy; "Show properties" applies it.
  const [sheet, setSheet] = useState<SearchFilters>(filters);
  const [sheetOpen, setSheetOpen] = useState(false);
  const data = served ? initial.data : own?.key === key ? own.data : null;
  const error = failed?.key === key ? failed.message : null;

  useEffect(() => {
    if (served || own?.key === key) return;
    // The server gave no city to go on: wait for this device's, so the results are asked for once.
    if (!cityReady && serverCity == null) return;
    let cancelled = false;
    api
      .search(parseFilters(new URLSearchParams(key), city))
      .then((r) => !cancelled && setOwn({ key, data: r }))
      .catch((e) => !cancelled && setFailed({ key, message: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [key, city, served, own?.key, cityReady, serverCity]);

  const toast = useToast();
  const [locating, setLocating] = useState(false);
  // A changed filter replaces the entry (Back leaves the results); a page of results is a link, so Back steps through pages.
  // The results on screen stay (dimmed) until the new ones are here.
  const apply = (f: SearchFilters) =>
    startTransition(() => {
      showFilters(f);
      router.replace(`/properties?${serializeFilters(f)}`, { scroll: false });
    });
  const pageHref = (n: number) => `/properties?${serializeFilters({ ...search, page: n })}`;
  /** A new page of results starts at its heading, not at the footer the pager sits above. */
  const toHeading = () => heading.current?.scrollIntoView({ block: "start" });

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
      <aside className="hidden glass self-start rounded-[20px] lg:sticky lg:top-24 lg:block lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white/90 px-4 pt-4 pb-3 backdrop-blur">
          <span className="text-base font-extrabold">Filters</span>
          <button type="button" className="text-sm font-bold text-brand hover:text-brand-dark" onClick={() => apply(resetFilters(filters))}>
            Reset
          </button>
        </div>
        <div className="px-4 pt-4 pb-4">
          <FiltersPanel filters={filters} onChange={apply} variant="list" />
        </div>
      </aside>

      <section className="flex min-w-0 flex-col gap-4 md:gap-6">
        {/* Desktop search lives in the page, not the header (phones have the bar below). */}
        <div className="hidden md:block">
          <ListingSearch />
        </div>

        <div className="flex items-center gap-2 md:hidden">
          {/* Back when the page before is ours; from a shared link or a search engine, home. */}
          <Link
            href={back.href}
            onClick={back.onClick}
            aria-label="Back"
            className="press glass flex size-12 shrink-0 items-center justify-center rounded-full text-ink hover:text-ink"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </Link>
          <Link
            href={`/search${filters.q ? `?q=${encodeURIComponent(filters.q)}` : ""}`}
            className="glass flex h-12 min-w-0 flex-1 items-center gap-3 rounded-full px-4 text-sm font-bold text-ink hover:text-ink"
          >
            <Search aria-hidden className="size-[18px] shrink-0 text-brand" strokeWidth={2.4} />
            <span className="truncate">{filters.q || `Anywhere in ${filters.city}`}</span>
          </Link>
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => {
              setSheet(filters);
              setSheetOpen(true);
            }}
            className={cx(
              "press flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-bold lg:hidden",
              // Red once filters are on.
              count ? "border-brand bg-brand text-white" : "border-line bg-white text-ink",
            )}
          >
            <SlidersHorizontal aria-hidden className={cx("size-4", !count && "text-brand")} />
            Filters{count ? ` · ${count}` : ""}
          </button>
          {!filters.womenFirst && (
            <button
              type="button"
              onClick={() => apply({ ...filters, womenFirst: true, page: 1 })}
              className="press flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-bold text-ink lg:hidden"
            >
              <Sparkles aria-hidden className="size-4 text-tag-dark" />
              Women-First
            </button>
          )}
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={c.remove}
              aria-label={`Remove filter ${c.label}`}
              className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-tag-bg px-4 text-sm font-semibold lg:h-8 lg:px-3 text-tag-dark hover:bg-tag-bg-hover"
            >
              {c.label}
              <X aria-hidden className="size-3.5 lg:size-3" />
            </button>
          ))}
        </div>

        {/* On a phone the title has a line to itself, with the count and the order side by side under it. */}
        <div ref={heading} className="grid scroll-mt-24 pt-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1">
          <h1 className="type-title max-md:col-span-2 max-md:text-2xl">{searchHeading(search, areas)}</h1>
          <p aria-live="polite" className="min-h-5 text-sm text-muted-foreground md:row-start-2">
            {data ? `${data.total} ${data.total === 1 ? "place" : "places"} found` : ""}
          </p>
          <div className="flex items-center gap-2 md:col-start-2 md:row-span-2 md:row-start-1">
            <Label htmlFor="sort" className="text-muted-foreground max-md:sr-only">Sort</Label>
            <Select value={filters.sort} onValueChange={(v) => sortBy(v as SearchSort)} disabled={locating}>
              <SelectTrigger id="sort" size="sm" className="text-sm max-md:border max-md:border-line max-md:data-[size=sm]:rounded-full max-md:bg-white md:min-w-40" aria-busy={locating}>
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
          <div aria-busy={pending} className={cx("flex flex-col gap-6 transition-opacity", pending && "opacity-50")}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-6">
              {/* Results arrive as a list: a short stagger, capped so the last card waits under 0.25s. */}
              {data.items.map((p, i) => (
                <div
                  key={p.id}
                  className="animate-in fade-in-0 slide-in-from-bottom-3 fill-mode-backwards duration-500 ease-emphasized motion-reduce:slide-in-from-bottom-0"
                  style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                >
                  <PropertyCard p={p} priority={i < 2} />
                </div>
              ))}
            </div>
            {data.pageCount > 1 && (
              // Real links: a crawler can follow them, and each page is its own history entry.
              <nav aria-label="Pages" className="flex flex-wrap items-center justify-center gap-2 pt-4">
                {pageWindow(data.page, data.pageCount).map((n, i) =>
                  n === "gap" ? (
                    <span key={`gap-${i}`} aria-hidden className="flex h-11 w-6 items-end justify-center pb-2 text-sm font-bold text-muted-foreground">
                      …
                    </span>
                  ) : (
                    <Link
                      key={n}
                      href={pageHref(n)}
                      scroll={false}
                      onClick={toHeading}
                      aria-label={`Page ${n}`}
                      aria-current={n === data.page ? "page" : undefined}
                      className={cx(
                        "flex size-11 items-center justify-center rounded-xl text-sm font-bold",
                        n === data.page ? "bg-brand text-white hover:text-white" : "border-[1.5px] border-line text-ink hover:border-line-2 hover:text-ink",
                      )}
                    >
                      {n}
                    </Link>
                  ),
                )}
                {data.page < data.pageCount && (
                  <ButtonLink href={pageHref(data.page + 1)} scroll={false} onClick={toHeading} rel="next" variant="neutral" size="sm" className="h-11">
                    Next
                  </ButtonLink>
                )}
              </nav>
            )}
          </div>
        )}
      </section>

      {/* 04 · Mobile filters sheet: the shared dialog, so focus moves in and stays, and Esc closes it */}
      <AppDialog open={sheetOpen} onClose={() => setSheetOpen(false)} title="Filters">
        <div className="pt-6 pb-6">
          <FiltersPanel filters={sheet} onChange={setSheet} variant="chips" />
        </div>
        {/* Stays in view while the filters scroll. The negative margins undo the sheet's own padding so the bar reaches its edges. */}
        <div className="sticky -bottom-[max(2rem,env(safe-area-inset-bottom))] -mx-6 -mb-[max(2rem,env(safe-area-inset-bottom))] flex gap-4 border-t border-line bg-white px-6 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] md:-bottom-8 md:-mx-8 md:-mb-8 md:px-8 md:pb-8">
          <Button variant="neutral" size="lg" className="shrink-0" onClick={() => setSheet(resetFilters(sheet))}>
            Reset
          </Button>
          <Button
            size="lg"
            className="min-w-0 flex-1"
            onClick={() => {
              apply(sheet);
              setSheetOpen(false);
            }}
          >
            Show properties
          </Button>
        </div>
      </AppDialog>
    </div>
  );
}

export function PropertiesView({ initial, city }: { initial: InitialResults | null; city: string | null }) {
  return (
    <Suspense fallback={<ResultsPageSkeleton />}>
      <ResultsView initial={initial} serverCity={city} />
    </Suspense>
  );
}
