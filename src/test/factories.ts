import { RATING_FACTORS, type Property, type RatingFactor } from "@/lib/domain/types";

const DAY = 86_400_000;

/** A valid live PG listing in Hyderabad. Override any field. */
export function makeProperty(overrides: Partial<Property> = {}): Property {
  const now = Date.now();
  const factors = Object.fromEntries(RATING_FACTORS.map((f) => [f, { sum: 0, count: 0 }])) as Record<
    RatingFactor,
    { sum: number; count: number }
  >;
  return {
    id: "p1",
    ownerId: "o1",
    type: "pg",
    sharing: "2_sharing",
    title: "Sunrise PG",
    rent: 8000,
    deposit: null,
    location: { city: "Hyderabad", locality: "Gachibowli", address: "Road 1", geo: null },
    photos: [],
    availableFor: "anyone",
    contact: { phone: "+919876543210", whatsapp: null, method: "both" },
    furnishing: null,
    food: false,
    amenities: [],
    electricity: null,
    availableFrom: null,
    description: "",
    status: "active",
    publishedAt: new Date(now - DAY),
    expiresAt: new Date(now + 10 * DAY),
    availabilityConfirmedAt: null,
    viewCount: 0,
    ratingSummary: { count: 0, average: null, factors },
    unitId: null,
    availableBeds: null,
    adminBlocked: false,
    adminBlockReason: null,
    featuredUntil: null,
    createdAt: new Date(now - DAY),
    updatedAt: new Date(now - DAY),
    ...overrides,
  };
}
