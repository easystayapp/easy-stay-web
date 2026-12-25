/** Domain entity → API DTO mapping. The only place DTOs are built. */
import { propertyName, roomOf } from "@/lib/domain/rooms";
import { offeredVisitSlots } from "@/lib/manage/models";
import type {
  CardSafety,
  EditableProperty,
  Me,
  OwnerListing,
  OwnerProfile,
  PropertyCard,
  PropertyDetail,
  RatingItem,
} from "@/types/api";
import { firstName } from "@/lib/domain/format";
import { canList, ownerStatus } from "@/lib/domain/owner";
import { daysLeft, effectiveStatus, freshAt, isFeatured } from "@/lib/domain/listing";
import type { SafetyBadge } from "@/lib/domain/ops";
import { factorAverage } from "@/lib/domain/rating";
import { dayKey } from "@/lib/domain/time";
import {
  RATING_FACTORS,
  type ContactChannel,
  type Property,
  type Rating,
  type RatingFactor,
  type User,
} from "@/lib/domain/types";
import type { PropertyInput } from "@/lib/domain/validation";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function factorAverages(p: Property): Record<RatingFactor, number | null> {
  const out = {} as Record<RatingFactor, number | null>;
  for (const f of RATING_FACTORS) out[f] = factorAverage(p.ratingSummary, f);
  return out;
}

export function toCardSafety(s: SafetyBadge | null | undefined): CardSafety | null {
  if (!s) return null;
  return { healthScore: s.healthScore, womenFirst: s.womenFirst.verified, ownerVerified: s.ownerKycVerified, verified: s.verified };
}

export function toCard(p: Property, safety?: SafetyBadge | null): PropertyCard {
  return {
    id: p.id,
    slug: p.slug ?? null,
    title: propertyName(p),
    type: p.type,
    sharing: p.sharing,
    rent: p.rent,
    locality: p.location.locality,
    city: p.location.city,
    availableFor: p.availableFor,
    furnishing: p.furnishing,
    food: p.food,
    amenities: p.amenities,
    coverUrl: p.photos[0]?.url ?? null,
    photos: p.photos.map((x) => x.url),
    availableFrom: iso(p.availableFrom),
    publishedAt: iso(p.publishedAt),
    freshAt: iso(freshAt(p)),
    rating: { average: p.ratingSummary.average, count: p.ratingSummary.count },
    safety: toCardSafety(safety),
    featured: isFeatured(p),
    room: roomOf(p)?.room ?? null,
    rooms: null,
  };
}

/** Buttons the listing's contact `method` allows (written with the listing, kept in step with owner settings). */
export function contactChannelsFor(p: Pick<Property, "contact">): ContactChannel[] {
  const m = p.contact.method;
  return m === "both" ? ["whatsapp", "call"] : [m];
}

export function toDetail(
  p: Property,
  owner: Pick<User, "displayName" | "createdAt"> | null,
  viewerId: string | null,
  ownerStats: Pick<OwnerProfile, "ownerRating" | "ratingCount" | "listings">,
  safety: SafetyBadge | null,
  now = new Date(),
): PropertyDetail {
  return {
    ...toCard(p, safety),
    safetyDetail: safety,
    status: effectiveStatus(p, now),
    deposit: p.deposit,
    address: p.location.address,
    geo: p.location.geo,
    electricity: p.electricity,
    description: p.description,
    factors: factorAverages(p),
    contactChannels: contactChannelsFor(p),
    availableBeds: p.type === "pg" && p.availableBeds != null && p.availableBeds > 0 ? p.availableBeds : null,
    floors: [],
    managedInApp: !!p.unitId,
    visitSlots: offeredVisitSlots(p.visitSlots),
    ownerId: p.ownerId,
    owner: {
      name: firstName(owner?.displayName ?? "Owner"),
      ...ownerStats,
      memberSince: owner?.createdAt ? iso(owner.createdAt) : null,
    },
    viewerIsOwner: viewerId === p.ownerId,
    adminBlockReason: viewerId === p.ownerId ? blockReason(p) : null,
    expiresAt: iso(p.expiresAt),
  };
}

export function toOwnerListing(p: Property, now = new Date()): OwnerListing {
  return {
    ...toCard(p),
    status: effectiveStatus(p, now),
    viewCount: p.viewCount,
    daysLeft: daysLeft(p, now),
    expiresAt: iso(p.expiresAt),
    managedInApp: !!p.unitId,
    availableBeds: p.availableBeds,
    adminBlockReason: blockReason(p),
  };
}

export function toRatingItem(r: Rating): RatingItem {
  return {
    id: r.id,
    authorName: r.authorName,
    relation: r.relation,
    scores: r.scores,
    combined: r.combined,
    review: r.review,
    verified: r.verified,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export function toMe(u: User, savedCount: number): Me {
  return {
    id: u.id,
    displayName: u.displayName,
    email: u.email,
    phone: u.phone,
    photoUrl: u.photoUrl,
    owner: u.owner ? { ...u.owner, enabledAt: iso(u.owner.enabledAt) } : null,
    ownerStatus: ownerStatus(u),
    ownerToolsOn: canList(u),
    ownerRequest: u.ownerRequest,
    ownerRequestedAt: iso(u.ownerRequestedAt),
    savedCount,
  };
}

export function toInput(p: Property): PropertyInput {
  return {
    type: p.type,
    sharing: p.sharing,
    title: p.title,
    rent: p.rent,
    deposit: p.deposit,
    city: p.location.city,
    locality: p.location.locality,
    address: p.location.address,
    geo: p.location.geo,
    photos: p.photos,
    availableFor: p.availableFor,
    whatsapp: p.contact.whatsapp ?? "",
    furnishing: p.furnishing,
    food: p.food,
    amenities: p.amenities,
    electricity: p.electricity,
    availableFrom: p.availableFrom ? dayKey(p.availableFrom) : null,
    description: p.description,
  };
}

export function toEditable(p: Property, now = new Date()): EditableProperty {
  return {
    id: p.id,
    slug: p.slug ?? null,
    status: effectiveStatus(p, now),
    contactPhone: p.contact.phone,
    publishedAt: iso(p.publishedAt),
    expiresAt: iso(p.expiresAt),
    viewCount: p.viewCount,
    adminBlockReason: blockReason(p),
    input: toInput(p),
  };
}

/** The reason to show the owner of a blocked listing, or null when not blocked. */
export function blockReason(p: Pick<Property, "adminBlocked" | "adminBlockReason">): string | null {
  return p.adminBlocked ? p.adminBlockReason || "No reason given" : null;
}
