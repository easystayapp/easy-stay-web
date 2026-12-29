import type { Metadata } from "next";
import { cache } from "react";
import { GENDER_LABEL, MIN_RATINGS_TO_SHOW, PROPERTY_TYPE_SHORT, SHARING_LABEL } from "@/lib/domain/catalog";
import { DomainError } from "@/lib/domain/errors";
import { formatRupees } from "@/lib/domain/format";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { areaName, slugify } from "@/lib/domain/landing";
import { getRepositories } from "@/lib/server/repositories";
import { getCatalog } from "@/lib/server/services/content";
import { getPropertyDetail } from "@/lib/server/services/properties";
import { type Resolved, resolveListing } from "@/lib/server/services/slugs";
import { absoluteUrl, jsonLd, pageOpenGraph, SITE_NAME } from "@/lib/seo";
import type { PropertyType } from "@/lib/domain/types";
import type { PropertyDetail } from "@/types/api";
import { PropertyDetails } from "./property-details";

/** schema.org type per listing: a long-term rental is an Accommodation, not a hotel-style LodgingBusiness. */
const LD_TYPE: Record<PropertyType, string> = { pg: "Accommodation", room: "Room", flat: "Apartment", hotel: "Hotel" };

/**
 * One fetch shared by metadata and the page. `param` is the listing's link name
 * ("sunrise-pg-kukatpally-hyderabad") or, on older links and printed codes, its id. A property with
 * rooms has a name too (`whole`): it shows a room that is online, and says nothing of that room in its title.
 *
 * - null: there is no such listing (the page answers "not found").
 * - `p` null: the listing exists but the public can't see it (paused, expired, blocked, a draft).
 *   The server doesn't know who is asking (sign-in lives in the browser), and the owner opens their
 *   own hidden listing at this address, so the page lets the browser ask as the signed-in person.
 * - `p` set: what anyone sees. A rented listing is still shown ("Sold out"), see getPropertyDetail.
 *
 * Anything else that goes wrong is thrown: a real error, not a "not available" page.
 */
const load = cache(async (param: string): Promise<(Resolved & { p: PropertyDetail | null }) | null> => {
  const repos = await getRepositories();
  const found = await resolveListing(repos, param);
  if (!found) return null;
  try {
    return { ...found, p: await getPropertyDetail(repos, found.id, null) };
  } catch (e) {
    if (!(e instanceof DomainError) || e.code !== "not_found") throw e;
    // A link name can outlive its listing: deleted is "not found", hidden is the owner's to see.
    return (await repos.properties.get(found.id)) ? { ...found, p: null } : null;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id: param } = await params;
  const listing = await load(param);
  // Thrown here as well as in the page: whichever runs first answers 404.
  if (!listing) notFound();
  const { p, slug, whole } = listing;
  if (!p) return { title: "Property not available", robots: { index: false, follow: true } };
  const id = slug ?? param;

  const type = PROPERTY_TYPE_SHORT[p.type];
  const title = `${p.title}${p.room && !whole ? `, ${p.room}` : ""} — ${type} in ${p.locality}, ${p.city}`;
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

export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: param } = await params;
  const listing = await load(param);
  if (!listing) notFound();
  const { p, slug, whole, id: listingId } = listing;
  // An id link (or a printed code) moves to the listing's name, for good.
  if (slug && slug !== param) permanentRedirect(`/properties/${slug}`);
  const id = slug ?? param;
  // City / area landing pages this listing belongs to (breadcrumbs + internal links).
  const city = p ? (await getCatalog(await getRepositories())).cities.find((c) => c.label.toLowerCase() === p.city.toLowerCase()) : null;
  const area = p ? areaName(p.locality) : "";
  const areaPath = city && slugify(area) ? `/pg/${city.id}/${slugify(area)}` : null;
  const ld =
    p && {
      "@context": "https://schema.org",
      "@type": LD_TYPE[p.type] ?? "Accommodation",
      name: p.room && !whole ? `${p.title}, ${p.room}` : p.title,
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
      <PropertyDetails id={listingId} whole={whole} initial={p} backHref={areaPath ?? (city ? `/pg/${city.id}` : "/properties")} />
      {city && (
        <nav aria-label="More places nearby" className="container-page pb-10">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-surface px-5 py-4 text-sm">
            <span className="font-bold">Explore more:</span>
            {areaPath && <Link href={areaPath}>PGs & hostels in {area}</Link>}
            <Link href={`/pg/${city.id}`}>All PGs in {city.label}</Link>
          </div>
        </nav>
      )}
    </>
  );
}
