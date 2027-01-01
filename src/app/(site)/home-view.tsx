"use client";

import { ArrowRight, BadgeCheck, BedDouble, Building2, CalendarClock, ChartColumn, CircleHelp, House, MapPin, PhoneCall, Plus, Search, ShieldCheck, SlidersHorizontal, Star, TrendingUp, Users, Utensils, Venus, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FeaturedCarousel } from "@/components/property/featured-carousel";
import { PropertyCard } from "@/components/property/property-card";
import { LocalityCombobox } from "@/components/search/locality-combobox";
import { useAuth } from "@/hooks/use-auth";
import { useStay } from "@/components/stay/stay-provider";
import { useCity } from "@/hooks/use-city";
import { AmbientLight } from "@/components/ui/ambient-light";
import { Button, ButtonLink } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avatar } from "@/components/ui/primitives";
import { CARD_GRID, PropertyGridSkeleton } from "@/components/ui/skeleton";
import { Reveal } from "@/components/ui/reveal";
import { api } from "@/lib/client/api";
import { cx } from "@/lib/client/cx";
import { welcomeSeen } from "@/lib/client/prefs";
import { useCatalog } from "@/hooks/use-catalog";
import { popularLocalities, type CategoryIcon, type HighlightIcon } from "@/lib/domain/content";
import type { HomeFeed, PropertyCard as PropertyCardData } from "@/types/api";
import { listingPath } from "@/lib/domain/slug";
import { emptyFilters, serializeFilters, type SearchFilters } from "@/lib/domain/search";
import type { PropertyType } from "@/lib/domain/types";

/** "For property owners" section: what listing gets you, in plain terms. */
const OWNER_BENEFITS = [
  { icon: Wallet, title: "Free to list", body: "List at no cost. It stays online until you take it off." },
  { icon: PhoneCall, title: "Direct calls & WhatsApp", body: "Seekers contact you themselves. No brokerage, no middlemen." },
  { icon: BadgeCheck, title: "Stand out as verified", body: "Add your ID and safety certificates to earn a Verified owner badge and safety score." },
  { icon: ChartColumn, title: "See who's looking", body: "Track views, enquiries and visit requests for every listing." },
] as const;
const OWNER_STEPS = ["Sign in", "Add your number", "Post your place"] as const;

/* Hero search bar: one bar of icon-led segments (stacked boxes on phones). */
const SEGMENT =
  "flex min-h-14 min-w-0 items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors max-md:bg-surface md:hover:bg-surface md:focus-within:bg-surface";
const SELECT_SEGMENT = "h-auto! border-0 shadow-none focus-visible:ring-2 focus-visible:ring-brand/30 data-[state=open]:bg-surface";
const SEGMENT_LABEL = "text-[11px] leading-4 font-bold tracking-[0.06em] text-muted-foreground uppercase";
const DIVIDER = "my-3 hidden w-px shrink-0 bg-line md:block";

function SegmentIcon({ icon: Icon, className }: { icon: typeof MapPin; className?: string }) {
  return (
    <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-xl bg-blush text-brand", className)}>
      <Icon aria-hidden className="size-[18px]" />
    </span>
  );
}

const HIGHLIGHT_ICON: Record<HighlightIcon, typeof House> = {
  shield: ShieldCheck,
  phone: PhoneCall,
  star: Star,
  calendar: CalendarClock,
};

/** Category icons are code; which categories exist (and their filters) comes from the database. */
const CATEGORY_ICON: Record<CategoryIcon, typeof House> = {
  pg: Building2,
  room: BedDouble,
  flat: House,
  female: Venus,
  coliving: Users,
  food: Utensils,
};

/** The width from which the hero shows the featured stays (Tailwind's `md`). */
const WIDE = "(min-width: 768px)";
const onWide = (changed: () => void) => {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", changed);
  return () => mq.removeEventListener("change", changed);
};

const NO_FEED: HomeFeed = { latest: [], topRated: [], owners: [], featured: [] };
/**
 * What each city's lists said last, for as long as the tab is open: coming back to the home page
 * shows them at once, and the request made then brings them up to date. Filled only in the browser,
 * after a fetch, so the first render still matches the server's.
 */
const lastFeeds = new Map<string, HomeFeed>();

/** One row of pills, one chosen. On phones it scrolls sideways to the screen's edges, with the chosen one in view. */
function PillRow({ label, options, value, onPick }: { label: string; options: { value: string; label: string }[]; value: string; onPick: (value: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    const on = el?.querySelector<HTMLElement>("[aria-pressed=true]");
    // Moves the row only: scrollIntoView would also move the page.
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [value]);
  return (
    <div
      ref={row}
      role="group"
      aria-label={label}
      className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(o.value)}
            className={cx(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm font-bold whitespace-nowrap transition-colors md:min-h-10",
              on ? "border-brand bg-brand text-white" : "border-line-2 bg-white text-ink hover:border-blush-line hover:bg-blush hover:text-brand-dark",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Three rows of three. */
const NEARBY_MAX = 9;

/**
 * "Available near …": the city's newest stays, or those of one of its popular areas, picked with
 * the pills. Mounted per city (`key`), so another city starts from all of its areas.
 */
function AvailableNear({ city, areas, latest, failed, onRetry }: { city: string; areas: string[]; /** Null while loading. */ latest: PropertyCardData[] | null; failed: boolean; onRetry: () => void }) {
  const [area, setArea] = useState("");
  // What each area looked at so far has: undefined while loading, null when it couldn't be loaded.
  const [found, setFound] = useState<Record<string, PropertyCardData[] | null | undefined>>({});
  const items = area ? found[area] : failed ? null : (latest ?? undefined);
  const place = area || city;

  const load = (name: string) => {
    setFound((f) => ({ ...f, [name]: undefined }));
    api
      .search({ ...emptyFilters(city), q: name })
      .then((r) => setFound((f) => ({ ...f, [name]: r.items.slice(0, NEARBY_MAX) })))
      .catch(() => setFound((f) => ({ ...f, [name]: null })));
  };
  const pick = (name: string) => {
    setArea(name);
    if (name && !found[name]) load(name);
  };

  return (
    <Reveal className="container-page pt-10 md:pt-12">
      <div className="mb-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-[22px] font-extrabold tracking-tight text-balance md:text-[26px]">Available near {place}</h2>
          <Link href={`/properties?${serializeFilters({ ...emptyFilters(city), q: area })}`} className="group inline-flex items-center gap-1 py-1 text-sm font-bold">
            <span>
              See all<span className="max-sm:sr-only"> properties</span>
            </span>
            <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
          </Link>
        </div>
        {areas.length > 0 && (
          <PillRow
            label={`Areas in ${city}`}
            options={[{ value: "", label: `All ${city}` }, ...areas.map((a) => ({ value: a, label: a }))]}
            value={area}
            onPick={pick}
          />
        )}
      </div>
      {items === undefined ? (
        <PropertyGridSkeleton count={3} label={`Loading stays near ${place}`} imageHeight="h-[220px]" grid={CARD_GRID} />
      ) : items === null ? (
        <div role="alert" className="flex flex-col items-center gap-4 rounded-[20px] bg-surface px-6 py-10 text-center text-sm text-muted-foreground">
          <p>We couldn&apos;t load stays near {place}. Check your connection and try again.</p>
          <Button variant="outline" size="sm" onClick={() => (area ? load(area) : onRetry())}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div role="status" className="flex flex-col items-center gap-4 rounded-[20px] bg-surface px-6 py-10 text-center text-sm text-muted-foreground">
          <p>No listings in {place} yet. Check back soon — or list your own place.</p>
          {area && (
            <Button variant="outline" size="sm" onClick={() => setArea("")}>
              See all of {city}
            </Button>
          )}
        </div>
      ) : (
        <div className={CARD_GRID}>
          {items.map((p) => (
            <PropertyCard key={p.id} p={p} imageHeight="h-[220px]" />
          ))}
        </div>
      )}
    </Reveal>
  );
}

export function HomeView() {
  const router = useRouter();
  const { cities, home } = useCatalog();
  const { city, setCity, ready: cityReady } = useCity();
  // Known only in the browser: the server and the first render say "narrow", so the markup matches.
  const wide = useSyncExternalStore(onWide, () => window.matchMedia(WIDE).matches, () => false);
  const { me } = useAuth();
  const { living, loading: stayLoading } = useStay();
  // Someone living in a place as a tenant isn't asked to list a property (and not while we don't know yet), as in the header.
  const pitchOwners = !!me?.ownerToolsOn || !(living || (!!me && stayLoading));
  const [loaded, setLoaded] = useState<{ city: string; data: HomeFeed; failed?: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const feed = loaded?.city === city ? loaded.data : (lastFeeds.get(city) ?? null);
  // The request failed and there is nothing from before to show: not the same as a city with no listings.
  const failed = loaded?.city === city && !!loaded.failed;
  const [q, setQ] = useState("");
  const [type, setType] = useState<PropertyType | "">("");
  const [budget, setBudget] = useState(0);

  useEffect(() => {
    if (!welcomeSeen() && window.matchMedia("(max-width: 767px)").matches) router.replace("/welcome");
  }, [router]);

  useEffect(() => {
    // Until the city remembered on this device is applied, `city` is the default one: asking now
    // would mean asking twice (once per city).
    if (!cityReady) return;
    let cancelled = false;
    api
      .home(city)
      .then((data) => {
        lastFeeds.set(city, data);
        if (!cancelled) setLoaded({ city, data });
      })
      // What was shown before stays; with nothing to show, the listings section offers to try again.
      .catch(() => !cancelled && setLoaded({ city, data: lastFeeds.get(city) ?? NO_FEED, failed: !lastFeeds.has(city) }));
    return () => {
      cancelled = true;
    };
  }, [city, cityReady, attempt]);

  const href = (f: Partial<SearchFilters>) => `/properties?${serializeFilters({ ...emptyFilters(city), ...f })}`;

  return (
    <>
      {/* No z-index or clipping on the section itself: the location suggestions open past its foot. */}
      <section className="relative bg-blush">
        <AmbientLight />
        <div className="container-page relative flex flex-wrap items-center gap-12 py-10 md:py-16">
          <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5 md:gap-6">
            <Select value={city} onValueChange={setCity}>
              <SelectTrigger
                size="sm"
                aria-label="Your city"
                className="h-9! gap-1.5 self-start rounded-full! border-0 bg-white pr-3 pl-3 text-[13px] font-extrabold text-brand-dark shadow-[0_1px_3px_rgba(30,27,31,0.08)] ring-1 ring-black/[0.04] transition-colors hover:bg-blush focus-visible:ring-2 focus-visible:ring-brand/30 data-[state=open]:bg-blush"
              >
                <MapPin aria-hidden className="size-4 text-brand" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                {cities.map((c) => (
                  <SelectItem key={c.id} value={c.label}>
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <h1 className="text-[clamp(2.1rem,5vw,3.6rem)] leading-[1.08] font-extrabold tracking-[-0.03em]">
              Find your stay.
              <br />
              <span className="text-brand">Connect directly.</span>
            </h1>
            <p className="max-w-[520px] text-base leading-relaxed text-muted-2 md:text-lg">
              Browse available places without signing up. When you find the one, call or WhatsApp the owner — no
              brokers in between.
            </p>
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                const b = home.budgets[budget];
                router.push(href({ q: q.trim(), types: type ? [type] : [], minRent: b?.minRent ?? null, maxRent: b?.maxRent ?? null }));
              }}
              className="flex flex-wrap items-stretch gap-1.5 rounded-[22px] border border-white bg-white p-2 shadow-[var(--shadow-pop)] md:flex-nowrap"
            >
              <div
                className={cx(SEGMENT, "relative flex-[2_1_240px] cursor-text")}
                onClick={(e) => {
                  if (!(e.target as HTMLElement).closest("[role=listbox]")) document.getElementById("hero-q")?.focus();
                }}
              >
                <SegmentIcon icon={MapPin} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <label htmlFor="hero-q" className={cx(SEGMENT_LABEL, "cursor-text")}>
                    Location
                  </label>
                  <LocalityCombobox
                    id="hero-q"
                    onListing={(href) => router.push(href)}
                    city={city}
                    value={q}
                    onChange={setQ}
                    placeholder={`Area in ${city}`}
                    className="static"
                    inputClassName="h-6 text-[15px] leading-6 font-bold text-ink placeholder:font-semibold placeholder:text-muted-foreground/80"
                    listClassName="top-[calc(100%+12px)] left-0 w-full"
                  />
                </span>
              </div>
              <span aria-hidden className={DIVIDER} />
              <Select value={type || "any"} onValueChange={(v) => setType(v === "any" ? "" : (v as PropertyType))}>
                <SelectTrigger id="hero-type" aria-label="Property type" className={cx(SEGMENT, SELECT_SEGMENT, "flex-[1_1_160px]")}>
                  <SegmentIcon icon={Building2} className="md:max-xl:hidden" />
                  <span className="flex min-w-0 flex-1 flex-col items-start">
                    <span className={SEGMENT_LABEL}>Type</span>
                    <span className="truncate text-[15px] leading-6 font-bold text-ink">
                      <SelectValue />
                    </span>
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any type</SelectItem>
                  <SelectItem value="pg">PG / Hostel</SelectItem>
                  <SelectItem value="room">Room</SelectItem>
                  <SelectItem value="flat">Flat</SelectItem>
                </SelectContent>
              </Select>
              <span aria-hidden className={DIVIDER} />
              <Select value={String(budget)} onValueChange={(v) => setBudget(Number(v))}>
                <SelectTrigger id="hero-budget" aria-label="Budget" className={cx(SEGMENT, SELECT_SEGMENT, "flex-[1_1_170px]")}>
                  <SegmentIcon icon={Wallet} className="md:max-xl:hidden" />
                  <span className="flex min-w-0 flex-1 flex-col items-start">
                    <span className={SEGMENT_LABEL}>Budget</span>
                    <span className="truncate text-[15px] leading-6 font-bold text-ink">
                      <SelectValue />
                    </span>
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {home.budgets.map((b, i) => (
                    <SelectItem key={b.label} value={String(i)}>
                      {b.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                type="submit"
                className="flex min-h-14 flex-[1_1_100%] items-center justify-center gap-2 rounded-2xl bg-brand px-6 text-[15px] font-extrabold text-white shadow-[0_8px_18px_rgba(214,40,67,0.28)] transition-[background-color,transform] hover:bg-brand-dark active:scale-[0.98] md:flex-none"
              >
                <Search aria-hidden className="size-[18px]" strokeWidth={2.4} />
                Search
              </button>
            </form>
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="mr-1 flex items-center gap-1.5 font-bold text-muted-2">
                <TrendingUp aria-hidden className="size-4 text-brand" />
                Popular in {city}
              </span>
              {popularLocalities(cities, city).map((l) => (
                <Link
                  key={l}
                  href={href({ q: l })}
                  className="rounded-full border border-white bg-white/80 px-3.5 py-2 font-semibold text-ink transition-colors hover:border-blush-line hover:bg-white hover:text-brand-dark"
                >
                  {l}
                </Link>
              ))}
              <Link
                href={href({})}
                aria-label="All filters"
                className="ml-auto flex items-center gap-1.5 rounded-full bg-white px-3 py-2 font-bold text-brand md:hidden"
              >
                <SlidersHorizontal aria-hidden className="size-4" />
                Filters
              </Link>
            </div>
          </div>
          {/* Above the fold on desktop: the same fixed-height box holds its place until the stays arrive. On phones nothing is mounted. */}
          <div className="hidden min-w-0 flex-[1_1_360px] md:block">
            {!wide || !feed ? (
              <div className="h-[420px] animate-pulse rounded-[32px] bg-blush-2" />
            ) : feed.featured.length ? (
              <FeaturedCarousel items={feed.featured} city={city} />
            ) : (
              <div className="flex h-[420px] items-center justify-center rounded-[32px] bg-blush-2">
                <Image src="/brand/logo-mark.png" alt="" width={220} height={194} className="h-auto w-[46%] max-w-[220px] opacity-90" />
              </div>
            )}
          </div>
        </div>
      </section>

      <AvailableNear
        key={city}
        city={city}
        areas={popularLocalities(cities, city)}
        latest={feed?.latest ?? null}
        failed={failed}
        onRetry={() => {
          setLoaded(null);
          setAttempt((n) => n + 1);
        }}
      />

      {feed && feed.topRated.length > 0 && (
        <Reveal className="container-page pt-12 md:pt-14">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="flex items-center gap-2 text-[22px] font-extrabold tracking-tight md:text-[26px]">
              <Star aria-hidden className="size-6 fill-current text-brand" />
              Top rated in {city}
            </h2>
            <Link href={href({ sort: "top_rated", minRating: 4 })} className="text-sm font-bold">
              See all top rated
            </Link>
          </div>
          <div className={CARD_GRID}>
            {feed.topRated.map((p) => (
              <PropertyCard key={p.id} p={p} imageHeight="h-[220px]" />
            ))}
          </div>
        </Reveal>
      )}

      {feed && (
        <Reveal className="container-page pt-12 md:pt-14">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[22px] font-extrabold tracking-tight md:text-[26px]">Top rated owners in {city}</h2>
            <span className="text-sm text-muted-foreground">Ranked by what their tenants say</span>
          </div>
          {feed.owners.length === 0 ? (
            <p className="rounded-[20px] bg-surface px-6 py-8 text-center text-sm text-muted-foreground">
              No owner ratings in {city} yet. Rate a place you contacted and help others find great owners.
            </p>
          ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
            {feed.owners.map((o) => (
              <li key={o.propertyId}>
                <Link
                  href={listingPath({ id: o.propertyId, slug: o.slug, propertySlug: o.propertySlug })}
                  className="lift flex items-center gap-4 rounded-[22px] border-[1.5px] border-line bg-white p-4 text-ink hover:border-blush-line hover:text-ink hover:shadow-[var(--shadow-card)]"
                >
                  <Avatar name={o.name} size={52} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate text-base font-extrabold">{o.name}</span>
                    <span className="flex items-center gap-1 text-sm font-bold">
                      <Star aria-hidden className="size-4 fill-current text-star" />
                      {o.rating.toFixed(1)}
                      <span className="font-medium text-muted-foreground">· {o.ratingCount} {o.ratingCount === 1 ? "rating" : "ratings"}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {o.listings} {o.listings === 1 ? "listing" : "listings"} · {o.locality}
                    </span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0 text-brand" />
                </Link>
              </li>
            ))}
          </ul>
          )}
        </Reveal>
      )}

      <Reveal className="container-page pt-12 md:pt-14">
        <h2 className="mb-5 text-[22px] font-extrabold tracking-tight md:text-[26px]">Browse by type</h2>
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
          {home.categories.map((c) => {
            const Icon = CATEGORY_ICON[c.icon] ?? House;
            const f: Partial<SearchFilters> = { types: c.types, genders: c.genders, food: c.food == null ? null : c.food ? "yes" : "no" };
            return (
              <Link
                key={c.title}
                href={href(f)}
                className="flex flex-col gap-1.5 rounded-[20px] border-[1.5px] border-line px-[18px] py-5 text-ink hover:border-blush-line hover:text-ink"
              >
                <Icon aria-hidden className="mb-1 size-6 text-brand" />
                <span className="text-[17px] font-extrabold">{c.title}</span>
                <span className="text-[13px] text-muted-foreground">{c.hint}</span>
              </Link>
            );
          })}
        </div>
      </Reveal>

      {cities.length > 1 && (
        <Reveal className="container-page pt-14 md:pt-16">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[22px] font-extrabold tracking-tight md:text-[26px]">Explore cities</h2>
            <span className="text-sm text-muted-foreground">Stays near the main job hubs</span>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cities.map((c) => (
              <Link
                key={c.id}
                href={`/pg/${c.id}`}
                onClick={() => setCity(c.label)}
                className="group flex flex-col gap-3 rounded-[22px] border-[1.5px] border-line p-5 text-ink transition-colors hover:border-blush-line hover:bg-blush/40 hover:text-ink"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="flex flex-col">
                    <span className="text-lg font-extrabold">{c.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {c.state} · {c.localities.length} areas
                    </span>
                  </span>
                  <span className="flex size-9 items-center justify-center rounded-full bg-blush text-brand transition-transform group-hover:translate-x-0.5">
                    <ArrowRight aria-hidden className="size-4" />
                  </span>
                </span>
                <span className="flex flex-wrap gap-1.5">
                  {c.popular.slice(0, 4).map((l) => (
                    <span key={l} className="rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-muted-2">
                      {l}
                    </span>
                  ))}
                </span>
              </Link>
            ))}
          </div>
        </Reveal>
      )}

      {home.highlights.length > 0 && (
        <Reveal aria-label="Why EasyStay" className="container-page pt-14 md:pt-16">
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {home.highlights.map((h) => {
              const Icon = HIGHLIGHT_ICON[h.icon] ?? ShieldCheck;
              return (
                <li key={h.title} className="flex items-start gap-3.5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-blush text-brand">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-[15px] font-extrabold">{h.title}</span>
                    <span className="text-[13px] leading-relaxed text-muted-foreground">{h.body}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Reveal>
      )}

      <Reveal className="container-page pt-14 md:pt-16">
        <h2 className="mb-5 text-[22px] font-extrabold tracking-tight md:text-[26px]">How EasyStay works</h2>
        <ol className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4">
          {home.steps.map((step, i) => (
            <li key={step.title} className="flex flex-col gap-2.5 rounded-[22px] bg-surface p-6">
              <span className="flex size-10 items-center justify-center rounded-xl bg-brand font-extrabold text-white">{i + 1}</span>
              <span className="text-lg font-extrabold">{step.title}</span>
              <span className="text-sm leading-relaxed text-muted-2">{step.body}</span>
            </li>
          ))}
        </ol>
      </Reveal>

      {pitchOwners && (
        <Reveal aria-label="For property owners" className="container-page pt-14 md:pt-16">
          <div className="grid gap-8 rounded-[28px] bg-blush p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-12 lg:p-10">
            <div className="flex flex-col gap-5">
              <span className="text-[11px] font-extrabold tracking-[0.14em] text-brand uppercase">For property owners</span>
              <h2 className="text-[26px] leading-tight font-extrabold tracking-tight md:text-[32px]">
                Own a PG, room or flat? Fill it faster.
              </h2>
              <p className="max-w-md text-[15px] leading-relaxed text-muted-2">
                Reach people looking in your area right now, and talk to them directly. Listing takes about 2 minutes.
              </p>
              <ol className="flex flex-wrap gap-2" aria-label="How to list">
                {OWNER_STEPS.map((step, i) => (
                  <li key={step} className="flex items-center gap-2 rounded-full bg-white py-1.5 pr-3.5 pl-1.5 text-[13px] font-bold shadow-[var(--shadow-card)]">
                    <span className="flex size-6 items-center justify-center rounded-full bg-brand text-xs font-extrabold text-white">{i + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
                <ButtonLink href={me?.ownerToolsOn ? "/manage/listings/new" : "/owner"} size="lg">
                  List your property
                </ButtonLink>
                <Link href="/help" className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-dark hover:text-brand">
                  How listing works
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </div>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {OWNER_BENEFITS.map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex flex-col gap-2.5 rounded-[20px] bg-white p-5 shadow-[var(--shadow-card)]">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-blush text-brand">
                    <Icon aria-hidden className="size-5" />
                  </span>
                  <span className="text-[15px] font-extrabold">{title}</span>
                  <span className="text-[13px] leading-relaxed text-muted-foreground">{body}</span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      )}

      {home.faqs.length > 0 && (
        <Reveal className="container-page pt-14 md:pt-16">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)] lg:gap-16">
            <div className="flex flex-col gap-3 lg:sticky lg:top-24 lg:self-start">
              <span className="mb-1 flex size-10 items-center justify-center rounded-xl bg-blush text-brand">
                <CircleHelp aria-hidden className="size-5" />
              </span>
              <h2 className="text-[22px] leading-tight font-extrabold tracking-tight md:text-[28px]">Questions, answered</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Quick answers about searching, contacting owners and listing a place on EasyStay.
              </p>
              <Link href="/help" className="mt-1 inline-flex w-fit items-center gap-1.5 text-sm font-bold text-brand hover:text-brand-dark">
                Visit the help centre
                <ArrowRight aria-hidden className="size-4" />
              </Link>
            </div>

            <div className="flex max-w-3xl flex-col gap-2.5">
              {home.faqs.map((f, i) => (
                <details
                  key={f.question}
                  open={i === 0}
                  className="group rounded-2xl border border-line bg-white transition-colors open:border-blush-line open:bg-blush/50 hover:border-blush-line [&_summary::-webkit-details-marker]:hidden"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-left text-[15px] leading-snug font-bold text-ink outline-none focus-visible:ring-3 focus-visible:ring-brand/30">
                    <span>{f.question}</span>
                    <Plus
                      aria-hidden
                      className="size-5 shrink-0 text-brand transition-transform duration-200 group-open:rotate-45"
                    />
                  </summary>
                  <p className="px-5 pb-4 text-sm leading-relaxed text-muted-2 md:pr-14">{f.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </Reveal>
      )}

      {pitchOwners && (
        <Reveal className="container-page py-14 md:py-16">
          <div className="flex flex-wrap items-center justify-between gap-6 rounded-[28px] bg-ink p-8 text-white md:p-10">
            <div className="flex flex-[1_1_420px] flex-col gap-2">
              <span className="text-[26px] font-extrabold tracking-tight md:text-[28px]">Own a PG, room or flat?</span>
              <span className="text-base leading-normal text-[#D9D2D4]">
                Turn on owner tools on your account and list in about 2 minutes. Free, and online until you take it off.
              </span>
            </div>
            <ButtonLink href={me?.ownerToolsOn ? "/manage/listings/new" : "/owner"} variant="coral" size="lg" className="text-base">
              List your property
            </ButtonLink>
          </div>
        </Reveal>
      )}
    </>
  );
}
