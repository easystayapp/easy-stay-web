import { Info } from "lucide-react";
import type { Metadata } from "next";
import { cache } from "react";
import { GENDER_LABEL, MIN_RATINGS_TO_SHOW, PROPERTY_TYPE_SHORT, SHARING_LABEL } from "@/lib/domain/catalog";
import { DomainError } from "@/lib/domain/errors";
import { formatRupees } from "@/lib/domain/format";
import Link from "@/components/ui/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { areaName, slugify } from "@/lib/domain/landing";
import { getRepositories } from "@/lib/server/repositories";
import { getCatalog } from "@/lib/server/services/content";
import { getPropertyDetail } from "@/lib/server/services/properties";
import { type Resolved, resolveListing } from "@/lib/server/services/slugs";
import { absoluteUrl, jsonLd, pageOpenGraph, SITE_NAME } from "@/lib/seo";
import type { PropertyType } from "@/lib/domain/types";
import { RestingProperty } from "@/components/property/room-availability";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { restingBuilding } from "@/lib/server/services/property-page";
import type { PropertyDetail, PropertyPlace } from "@/types/api";
import { PropertyDetails } from "./property-details";

/** schema.org type per listing: a long-term rental is an Accommodation, not a hotel-style LodgingBusiness. */
const LD_TYPE: Record<PropertyType, string> = { pg: "Accommodation", room: "Room", flat: "Apartment", hotel: "Hotel" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ option?: string | string[] }> };
const optionOf = async (q: Props["searchParams"]) => {
  const { option } = await q;
  return typeof option === "string" && option ? option : null;
};

/**
 * One fetch shared by metadata and the page. `param` is the listing's link name
 * ("sunrise-pg-kukatpally-hyderabad") or, on older links and printed codes, its id. A property with
 * rooms has one page, under its own name: it shows a room that is online, or the one in `?option=`,
 * lists every room by floor with what is free in it, and never says who lives there.
 *
 * - `place` set: no room of the property has a page now, so the property itself is shown.
 * - null: there is no such listing (the page answers "not found").
 * - `p` null: the listing exists but the public can't see it (paused, expired, blocked, a draft).
 *   The server doesn't know who is asking (sign-in lives in the browser), and the owner opens their
 *   own hidden listing at this address, so the page lets the browser ask as the signed-in person.
 * - `p` set: what anyone sees. A rented listing is still shown ("Sold out"), see getPropertyDetail.
 *
 * Anything else that goes wrong is thrown: a real error, not a "not available" page.
 */
const load = cache(async (param: string, option: string | null): Promise<(Resolved & { p: PropertyDetail | null; place: PropertyPlace | null }) | null> => {
  const repos = await getRepositories();
  const found = await resolveListing(repos, param, option);
  if (!found) return null;
  // Null when EasyStay took the property down: the page then says it isn't available.
  if (!found.id) return { ...found, p: null, place: found.whole && (await restingBuilding(repos, found.whole)) };
  try {
    return { ...found, p: await getPropertyDetail(repos, found.id, null), place: null };
  } catch (e) {
    if (!(e instanceof DomainError) || e.code !== "not_found") throw e;
    // The room closed between the two reads: the property itself is still there.
    const place = found.whole && (await restingBuilding(repos, found.whole));
    if (place) return { ...found, p: null, place };
    // A link name can outlive its listing: deleted is "not found", hidden is the owner's to see.
    return (await repos.properties.get(found.id)) ? { ...found, p: null, place: null } : null;
  }
});

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id: param } = await params;
  const listing = await load(param, await optionOf(searchParams));
  // Thrown here as well as in the page: whichever runs first answers 404.
  if (!listing) notFound();
  const { p, slug, place } = listing;
  if (place) return { title: place.place ? `${place.name} — ${place.place}` : place.name, robots: { index: false, follow: true } };
  if (!p) return { title: "Property not available", robots: { index: false, follow: true } };
  const id = slug ?? param;

  const type = PROPERTY_TYPE_SHORT[p.type];
  const title = `${p.title} — ${type} in ${p.locality}, ${p.city}`;
  const summary = `${SHARING_LABEL[p.sharing]} ${type} for ${GENDER_LABEL[p.availableFor].toLowerCase()} in ${p.locality}, ${p.city}. ${formatRupees(p.rent)}/month. Contact the owner directly on ${SITE_NAME}.`;
  const description = p.description ? `${summary} ${p.description}`.slice(0, 300) : summary;
  return {
    title,
    description,
    alternates: { canonical: `/properties/${id}` },
    // Share image: the generated card in ./opengraph-image.tsx (photo, rent, area, rating).
    openGraph: pageOpenGraph({ type: "website", url: absoluteUrl(`/properties/${id}`), title, description }),
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function PropertyPage({ params, searchParams }: Props) {
  const { id: param } = await params;
  const listing = await load(param, await optionOf(searchParams));
  if (!listing) notFound();
  const { p, slug, whole, option, place, id: listingId } = listing;
  // An id link (or a printed code) moves to the listing's name, for good.
  if (slug && slug !== param) {
    // A room moves to its property's name. Not for good: which room that name opens by itself changes.
    if (whole) redirect(`/properties/${slug}${option ? `?${new URLSearchParams({ option })}` : ""}`);
    permanentRedirect(`/properties/${slug}`);
  }
  if (place) return <RestingProperty p={place} />;
  if (!listingId) {
    return (
      <div className="container-page py-12">
        <EmptyState icon={<Info className="size-7" />} title="This place isn't available" body="This property isn’t on EasyStay at the moment." action={<ButtonLink href="/properties" size="sm">Find similar places</ButtonLink>} />
      </div>
    );
  }
  const id = slug ?? param;
  // City / area landing pages this listing belongs to (breadcrumbs + internal links).
  const city = p ? (await getCatalog(await getRepositories())).cities.find((c) => c.label.toLowerCase() === p.city.toLowerCase()) : null;
  const area = p ? areaName(p.locality) : "";
  const areaPath = city && slugify(area) ? `/pg/${city.id}/${slugify(area)}` : null;
  const ld =
    p && {
      "@context": "https://schema.org",
      "@type": LD_TYPE[p.type] ?? "Accommodation",
      name: p.title,
      url: absoluteUrl(`/properties/${id}`),
      description: p.description || undefined,
      image: p.photos.slice(0, 6),
      // The area and its city; the state only when the city is one we know. Never the city as the region.
      address: {
        "@type": "PostalAddress",
        streetAddress: p.address || undefined,
        addressLocality: [p.locality, p.city].filter(Boolean).join(", "),
        addressRegion: city?.state || undefined,
        addressCountry: "IN",
      },
      ...(p.geo && { geo: { "@type": "GeoCoordinates", latitude: p.geo.lat, longitude: p.geo.lng } }),
      // The monthly rent. A hotel keeps the price range its type expects.
      ...(p.type === "hotel"
        ? { priceRange: `${formatRupees(p.rent)} per month` }
        : {
            offers: {
              "@type": "Offer",
              price: p.rent,
              priceCurrency: "INR",
              priceSpecification: { "@type": "UnitPriceSpecification", price: p.rent, priceCurrency: "INR", unitCode: "MON" },
              availability: p.status === "active" ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
              url: absoluteUrl(`/properties/${id}`),
            },
          }),
      // Only once the page itself shows stars (the same threshold as the cards); never an empty aggregate.
      ...(p.rating.count >= MIN_RATINGS_TO_SHOW && p.rating.average !== null && {
        aggregateRating: { "@type": "AggregateRating", ratingValue: Number(p.rating.average.toFixed(1)), ratingCount: p.rating.count, bestRating: 5, worstRating: 1 },
      }),
    };
  const crumbs =
    p && city
      ? [
          { name: "Home", path: "/" },
          { name: `PG in ${city.label}`, path: `/pg/${city.id}` },
          ...(areaPath ? [{ name: area, path: areaPath }] : []),
          { name: p.title, path: `/properties/${id}` },
        ]
      : null;
  const breadcrumbLd = crumbs && {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: absoluteUrl(c.path) })),
  };

  return (
    <>
      {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbLd ? [ld, breadcrumbLd] : ld) }} />}
      {/* The listing as anyone sees it is in the HTML; the browser asks again only for a signed-in person. */}
      <PropertyDetails key={listingId} id={listingId} rooms={whole?.rooms} path={`/properties/${id}`} initial={p} backHref={areaPath ?? (city ? `/pg/${city.id}` : "/properties")} />
      {city && (
        <nav aria-label="More places nearby" className="container-page pb-10">
          <div className="glass flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-6 py-4 text-sm [&_a]:text-brand-dark">
            <span className="font-bold">Explore more:</span>
            {areaPath && <Link href={areaPath}>PGs & hostels in {area}</Link>}
            <Link href={`/pg/${city.id}`}>All PGs in {city.label}</Link>
          </div>
        </nav>
      )}
    </>
  );
}
