import { ArrowRight, BedDouble, Building2, ChevronRight, House, MapPin, SlidersHorizontal, Utensils, Venus, type LucideIcon } from "lucide-react";
import { AmbientLight } from "@/components/ui/ambient-light";
import { ButtonLink } from "@/components/ui/button";
import { CARD_GRID } from "@/components/ui/skeleton";
import Link from "@/components/ui/link";
import { PropertyCard } from "@/components/property/property-card";
import { GUIDES } from "@/content/guides";
import { cx } from "@/lib/client/cx";
import { formatRupees } from "@/lib/domain/format";
import { emptyFilters, serializeFilters, type SearchFilters } from "@/lib/domain/search";
import type { Landing } from "@/lib/server/services/landing";
import { absoluteUrl, jsonLd } from "@/lib/seo";
import { listingPath } from "@/lib/domain/slug";

/** "Gachibowli, Hyderabad" or "Hyderabad". */
export const placeOf = (l: Landing) => (l.area ? `${l.area}, ${l.city.label}` : l.city.label);
export const landingPath = (l: Landing) => (l.areaSlug ? `/pg/${l.city.id}/${l.areaSlug}` : `/pg/${l.city.id}`);

/** Questions answered from the live numbers, so the text is accurate and unique per page. */
export function landingFaqs(l: Landing): { q: string; a: string }[] {
  const place = placeOf(l);
  const s = l.stats;
  if (!s.count) return [];
  const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  // The counts are of places (one per property), not of listings (one per room).
  const [isOne, areMany] = ["place is", "places are"];
  const faqs = [
    {
      q: `What is the rent for a PG in ${place}?`,
      a:
        s.minRent === s.maxRent
          ? `Listings on EasyStay in ${place} are about ${formatRupees(s.minRent!)} per month.`
          : `Listings on EasyStay in ${place} range from ${formatRupees(s.minRent!)} to ${formatRupees(s.maxRent!)} per month, with a typical rent of ${formatRupees(s.medianRent!)}.`,
    },
    {
      q: `Are there PGs for women in ${place}?`,
      a: s.female
        ? `Yes. ${some(s.female, isOne, areMany)} for women${s.anyone ? ` and ${s.anyone} ${s.anyone === 1 ? "is" : "are"} open to anyone` : ""}.`
        : s.anyone
          ? `${some(s.anyone, isOne, areMany)} open to anyone. Use the gender filter to see new women-only places as they're listed.`
          : `Not right now. Save your search and check back, as new places are listed every day.`,
    },
    {
      q: `Do PGs in ${place} include food?`,
      a: s.withFood
        ? `${s.withFood} of ${some(s.count, "place includes", "places include")} meals. Filter by "Food available" to see them.`
        : `None of the current listings include meals; many are close to messes and tiffin services.`,
    },
    {
      q: `Is there a brokerage fee to rent through EasyStay?`,
      a: `No. You contact the owner directly by call or WhatsApp. EasyStay charges seekers nothing.`,
    },
  ];
  return faqs;
}

/** Areas in the row above the listings; a city with more lists the rest under them. */
const AREAS_IN_ROW = 12;
/** With fewer listings than a row holds, an invitation to owners fills it. By how many there are: the columns left. */
const OWNER_TILE_COLUMNS: Record<number, string> = { 1: "lg:[grid-column:2/-1]", 2: "lg:[grid-column:3/-1]" };

const PILL = "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-bold whitespace-nowrap transition-colors md:min-h-10";
const PILL_OFF = "border-line-2 bg-white text-ink hover:border-blush-line hover:bg-blush hover:text-brand-dark";
const H2 = "text-[22px] font-extrabold tracking-tight text-balance md:text-[26px]";

/** The searches worth one tap from here. Each count is what its link opens; one that would narrow nothing is left out. */
function quickFilters({ stats: s }: Landing): { icon: LucideIcon; label: string; count: number; filters: Partial<SearchFilters> }[] {
  return [
    { icon: Building2, label: "PG / hostel", count: s.pg, filters: { types: ["pg" as const] } },
    { icon: BedDouble, label: "Rooms", count: s.room, filters: { types: ["room" as const] } },
    { icon: House, label: "Flats", count: s.flat, filters: { types: ["flat" as const] } },
    // As in search: a place open to anyone suits women too.
    { icon: Venus, label: "Open to women", count: s.female + s.anyone, filters: { genders: ["female" as const] } },
    { icon: Utensils, label: "With food", count: s.withFood, filters: { food: "yes" as const } },
  ].filter((f) => f.count > 0 && f.count < s.count);
}

function AreaPill({ href, name, count, current }: { href: string; name: string; count?: number; current?: boolean }) {
  return (
    <li className="shrink-0">
      <Link href={href} aria-current={current ? "page" : undefined} className={cx(PILL, current ? "border-brand bg-brand text-white hover:text-white" : PILL_OFF)}>
        <span>
          <span className="sr-only">PG in </span>
          {name}
        </span>
        {count != null && <span className={cx("font-semibold", !current && "text-muted-foreground")}>{count}</span>}
      </Link>
    </li>
  );
}

function OwnerTile({ city, className }: { city: string; className?: string }) {
  return (
    <div className={cx("flex flex-col items-start justify-center gap-4 rounded-[20px] bg-blush p-6 md:p-8", className)}>
      <div className="flex max-w-md flex-col gap-1.5">
        <h3 className="text-lg leading-snug font-extrabold text-balance">Own a place in {city}?</h3>
        <p className="text-sm leading-relaxed text-muted-2">List at no cost. Seekers call or WhatsApp you themselves.</p>
      </div>
      <ButtonLink href="/owner" variant="outline" size="sm">
        List your property
      </ButtonLink>
    </div>
  );
}

export function LandingPage({ l }: { l: Landing }) {
  const place = placeOf(l);
  const s = l.stats;
  const faqs = landingFaqs(l);
  const crumbs = [
    { name: "Home", path: "/" },
    { name: `PG in ${l.city.label}`, path: `/pg/${l.city.id}` },
    ...(l.area ? [{ name: l.area, path: landingPath(l) }] : []),
  ];
  const searchHref = (f: Partial<SearchFilters> = {}) => `/properties?${serializeFilters({ ...emptyFilters(l.city.label), q: l.area ?? "", ...f })}`;
  const cityPath = `/pg/${l.city.id}`;
  const chips = quickFilters(l);
  const guides = GUIDES.filter((g) => !g.liveCity || g.liveCity.city === l.city.id);
  const moreAreas = l.areas.slice(AREAS_IN_ROW, AREAS_IN_ROW + 40);

  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: absoluteUrl(c.path) })),
    },
    ...(l.listings.length
      ? [{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `PGs, hostels and rooms in ${place}`,
          itemListElement: l.listings.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: absoluteUrl(listingPath(p)), name: p.title })),
        }]
      : []),
    ...(faqs.length
      ? [{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }]
      : []),
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />

      <header className="relative bg-blush">
        <AmbientLight open />
        <div className="container-page relative flex flex-col gap-4 pt-5 pb-8 md:pt-7 md:pb-11">
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-1 text-[13px] text-muted-2">
              {crumbs.map((c, i) => (
                <li key={c.path} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight aria-hidden className="size-3.5" />}
                  {i === crumbs.length - 1 ? <span aria-current="page" className="font-semibold text-ink">{c.name}</span> : <Link href={c.path} className="py-1 font-semibold text-brand-dark">{c.name}</Link>}
                </li>
              ))}
            </ol>
          </nav>
          <h1 className="text-[30px] leading-[1.12] font-extrabold tracking-[-0.025em] text-balance md:text-[42px]">
            PGs, Hostels & Rooms in {place}
          </h1>
          <p className="max-w-[65ch] text-base leading-relaxed text-muted-2">
            {s.count
              ? `${s.count} ${s.count === 1 ? "place" : "places"} to rent in ${place}${s.minRent ? `, from ${formatRupees(s.minRent)} a month` : ""}${s.medianRent && s.minRent !== s.maxRent ? ` (typical rent ${formatRupees(s.medianRent)})` : ""}. `
              : `No places listed in ${place} yet. `}
            Browse PGs, hostels, rooms and flats without signing up, then call or WhatsApp the owner directly. No brokers, no brokerage.
          </p>
          {chips.length > 0 && (
            <ul aria-label="Quick filters" className="flex flex-wrap gap-2 pt-1">
              {chips.map(({ icon: Icon, label, count, filters }) => (
                <li key={label}>
                  <Link href={searchHref(filters)} className={cx(PILL, "border-white bg-white text-ink hover:border-blush-line hover:text-brand-dark")}>
                    <Icon aria-hidden className="size-4 text-brand" />
                    {label}
                    <span className="font-semibold text-muted-foreground">{count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>

      <div className="container-page flex flex-col gap-12 pt-8 pb-12 md:gap-16 md:pt-10 md:pb-16">
        <section aria-labelledby="listings-title" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <h2 id="listings-title" className={H2}>Available in {place}</h2>
            {l.listings.length > 0 && (
              <ButtonLink href={searchHref()} variant="neutral" size="sm">
                <SlidersHorizontal aria-hidden className="size-4 text-brand" />
                Filter by rent, sharing & food
              </ButtonLink>
            )}
          </div>

          {l.areas.length > 0 && (
            <nav aria-label={`Areas in ${l.city.label}`}>
              {/* One row that scrolls to the screen's edges on phones, as on the home page. `relative` keeps the hidden words inside what scrolls. */}
              <ul className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:px-0 [&::-webkit-scrollbar]:hidden">
                <AreaPill href={cityPath} name={`All ${l.city.label}`} current={!l.area} />
                {l.area && <AreaPill href={landingPath(l)} name={l.area} count={s.count} current />}
                {l.areas.slice(0, AREAS_IN_ROW).map((a) => (
                  <AreaPill key={a.slug} href={`${cityPath}/${a.slug}`} name={a.name} count={a.count} />
                ))}
              </ul>
            </nav>
          )}

          {l.listings.length ? (
            <div className={CARD_GRID}>
              {l.listings.map((p, i) => <PropertyCard key={p.id} p={p} imageHeight="h-[220px]" priority={i < 2} />)}
              {l.listings.length in OWNER_TILE_COLUMNS && <OwnerTile city={l.city.label} className={OWNER_TILE_COLUMNS[l.listings.length]} />}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-[20px] bg-surface px-6 py-12 text-center">
              <p className="max-w-md text-[15px] leading-relaxed text-muted-2">
                Nothing listed in {place} right now. {l.area ? `See what is available in the rest of ${l.city.label}` : "Look in another city"}, or list your own place.
              </p>
              <div className="flex flex-wrap justify-center gap-2.5">
                {l.area ? <ButtonLink href={cityPath} size="sm">See all of {l.city.label}</ButtonLink> : <ButtonLink href="/" size="sm">Choose another city</ButtonLink>}
                <ButtonLink href="/owner" variant="outline" size="sm">List your property</ButtonLink>
              </div>
            </div>
          )}

          {s.count > l.listings.length && (
            <ButtonLink href={searchHref()} variant="outline" className="self-center">
              See all {s.count} places
              <ArrowRight aria-hidden />
            </ButtonLink>
          )}
        </section>

        {moreAreas.length > 0 && (
          <section aria-labelledby="areas-title" className="flex flex-col gap-5">
            <h2 id="areas-title" className={H2}>More areas in {l.city.label}</h2>
            <ul className="grid grid-cols-2 gap-x-6 sm:grid-cols-3 lg:grid-cols-4">
              {moreAreas.map((a) => (
                <li key={a.slug}>
                  <Link href={`${cityPath}/${a.slug}`} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink hover:text-brand-dark">
                    <MapPin aria-hidden className="size-4 shrink-0 text-brand" />
                    <span className="min-w-0">PG in {a.name}</span>
                    <span className="text-muted-foreground">{a.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {faqs.length > 0 && (
          <section aria-labelledby="faq-title" className="grid gap-4 lg:grid-cols-[1fr_2fr] lg:gap-12">
            <h2 id="faq-title" className={H2}>Renting in {place}: common questions</h2>
            <div className="divide-y divide-line-2 border-y border-line-2">
              {faqs.map((f) => (
                <div key={f.q} className="py-5">
                  <h3 className="text-base leading-snug font-bold">{f.q}</h3>
                  <p className="mt-1.5 max-w-[70ch] text-[15px] leading-relaxed text-muted-2">{f.a}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="guides-title" className="flex flex-col gap-5">
          <h2 id="guides-title" className={H2}>Before you rent</h2>
          <ul className={cx("grid gap-4 sm:grid-cols-2", guides.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
            {guides.map((g) => (
              <li key={g.slug}>
                <Link href={`/guides/${g.slug}`} className="lift flex h-full flex-col gap-3 rounded-[20px] border border-line bg-white p-5 text-ink hover:border-blush-line hover:text-ink hover:shadow-[var(--shadow-card)]">
                  <span className="text-base leading-snug font-extrabold text-balance">{g.title}</span>
                  <span className="mt-auto text-[13px] font-semibold text-muted-foreground">{g.readMinutes} min read</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
