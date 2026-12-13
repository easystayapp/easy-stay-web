import { RATING_FACTORS, type Property, type RatingFactor, type User } from "@/lib/domain/types";
import type { AuthUser } from "@/lib/server/auth";
import { memoryStore } from "@/lib/server/repositories/memory";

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

/** An ordinary signed-in person, or an approved owner with owner tools on. */
export function makeUser(id: string, owner = false): User {
  const now = new Date();
  return {
    id,
    displayName: owner ? "Rahul" : "Asha",
    email: `${id}@example.com`,
    phone: null,
    photoUrl: null,
    role: owner ? "owner" : null,
    ownerRequest: null,
    ownerRequestedAt: null,
    owner: owner
      ? {
          enabled: true,
          enabledAt: now,
          contactPhone: "+919876543210",
          whatsappPhone: null,
          contactMethod: "both",
          greeting: null,
          notify: { expiryReminders: true, newRating: true, weeklySummary: false },
          visitSlots: [],
        }
      : null,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeAuth(uid: string): AuthUser {
  return { uid, email: `${uid}@example.com`, name: null, picture: null, emailVerified: true, admin: false, authTime: Date.now(), idToken: "test-token" };
}

/** Stores the users and listings in the in-memory database. */
export function seed({ users = [], properties = [] }: { users?: User[]; properties?: Property[] }) {
  const s = memoryStore();
  for (const u of users) s.users.set(u.id, u);
  for (const p of properties) s.properties.set(p.id, p);
}
