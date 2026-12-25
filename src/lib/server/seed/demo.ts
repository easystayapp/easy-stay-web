/**
 * Demo data written through the repository interfaces, so the same seed
 * works for every backend (`npm run seed` for Firestore; automatic for the
 * in-memory backend).
 */
import { combinedScore } from "@/lib/domain/rating";
import { addDays } from "@/lib/domain/time";
import type {
  Amenity,
  Furnishing,
  Gender,
  Photo,
  Property,
  PropertyType,
  Rating,
  RatingRelation,
  SharingOption,
  User,
} from "@/lib/domain/types";
import { emptySummary } from "@/lib/domain/rating";
import { womenFirstUntil, type PropertySafety } from "@/lib/domain/ops";
import { PATHS, type Repositories } from "../repositories/types";

const OWNER_ID = "demo-owner-rahul";

/**
 * Bundled CC0 demo photos (public/demo/photos, sources in CREDITS.txt).
 * Served as static files, so they work with every storage backend.
 */
const DEMO_PHOTOS: Record<string, string[]> = {
  "Single Sharing PG": ["hostel-single-room", "hostel-twin-room", "pg-common-room"],
  "2 BHK Flat": ["flat-kitchen-living", "flat-open-plan-2", "flat-kitchen", "flat-hallway"],
  "Double Sharing Room": ["room-wardrobe", "studio-room", "flat-hallway"],
  "Girls Hostel, 3 Sharing": ["hostel-bunk-room", "pg-common-room", "apartment-building"],
  "Double Sharing PG": ["hostel-twin-room", "hostel-bunk-room", "pg-common-room"],
  "Executive PG, Single": ["pg-common-room", "hotel-style-room", "apartment-building"],
  "Single PG with AC": ["hotel-style-room", "hostel-single-room", "apartment-building"],
  "1 RK near Hitech City": ["studio-room", "flat-kitchen-2", "flat-hallway"],
  "3 BHK Family Flat": ["flat-living-room", "flat-open-plan", "flat-kitchen", "flat-open-plan-2"],
};

export function demoPhotos(title: string): Photo[] {
  return (DEMO_PHOTOS[title] ?? []).map((name) => ({ url: `/demo/photos/${name}.jpg`, path: `demo/photos/${name}.jpg` }));
}

/** Adds bundled photos to demo listings that don't have any yet. Returns how many were updated. */
export async function backfillDemoPhotos(repos: Repositories): Promise<number> {
  const listings = await repos.properties.listByOwner(OWNER_ID);
  let updated = 0;
  for (const p of listings) {
    const photos = demoPhotos(p.title);
    if (p.photos.length || !photos.length) continue;
    await repos.properties.update(p.id, { photos });
    updated++;
  }
  return updated;
}

interface Seed {
  title: string;
  type: PropertyType;
  sharing: SharingOption;
  rent: number;
  deposit: number | null;
  locality: string;
  gender: Gender;
  furnishing: Furnishing | null;
  food: boolean;
  amenities: Amenity[];
  availableInDays: number;
  publishedDaysAgo: number;
  ratings: [number, number, number, number, number | null][];
  description: string;
}

const SEEDS: Seed[] = [
  { title: "Single Sharing PG", type: "pg", sharing: "1_sharing", rent: 8000, deposit: 8000, locality: "Madhapur", gender: "male", furnishing: "furnished", food: true, amenities: ["wifi", "ac", "parking", "attached_bath"], availableInDays: 0, publishedDaysAgo: 10, ratings: [[5, 5, 4, 5, 4], [4, 5, 3, 4, null], [5, 4, 4, 4, 4], [4, 5, 5, 4, 5]], description: "Walking distance to Hitech City metro. Daily housekeeping, home-style meals twice a day, power backup and 24×7 security." },
  { title: "2 BHK Flat", type: "flat", sharing: "2bhk", rent: 18000, deposit: 50000, locality: "Kondapur", gender: "anyone", furnishing: "semi", food: false, amenities: ["parking", "attached_bath"], availableInDays: 0, publishedDaysAgo: 12, ratings: [[4, 4, 4, 4, null], [4, 5, 4, 4, null], [4, 4, 5, 4, null]], description: "Bright east-facing flat on the 3rd floor with lift, covered parking and a balcony. Close to Botanical Garden." },
  { title: "Double Sharing Room", type: "room", sharing: "single_room", rent: 6000, deposit: 6000, locality: "Gachibowli", gender: "anyone", furnishing: "furnished", food: false, amenities: ["wifi"], availableInDays: 0, publishedDaysAgo: 3, ratings: [], description: "Spacious room near DLF Cyber City, shared kitchen, Wi-Fi included." },
  { title: "Girls Hostel, 3 Sharing", type: "pg", sharing: "3_sharing", rent: 5500, deposit: 5000, locality: "Kukatpally", gender: "female", furnishing: "furnished", food: true, amenities: ["wifi"], availableInDays: 0, publishedDaysAgo: 1, ratings: [[4, 4, 4, 4, 4], [5, 4, 4, 5, 4], [4, 4, 3, 4, 3]], description: "Safe, CCTV-monitored hostel 5 minutes from KPHB metro. Veg and non-veg meals." },
  { title: "Double Sharing PG", type: "pg", sharing: "2_sharing", rent: 6500, deposit: 6500, locality: "Gachibowli", gender: "male", furnishing: "furnished", food: true, amenities: ["ac"], availableInDays: 6, publishedDaysAgo: 4, ratings: [[4, 4, 4, 4, 4], [4, 4, 4, 4, 4], [4, 4, 4, 4, 4]], description: "AC rooms, washing machine, RO water and meals included." },
  { title: "Executive PG, Single", type: "pg", sharing: "1_sharing", rent: 9500, deposit: 10000, locality: "Gachibowli", gender: "male", furnishing: "furnished", food: true, amenities: ["wifi", "parking"], availableInDays: 0, publishedDaysAgo: 2, ratings: [], description: "Premium single rooms near DLF with gym access and housekeeping." },
  { title: "Single PG with AC", type: "pg", sharing: "1_sharing", rent: 9000, deposit: 9000, locality: "Gachibowli", gender: "anyone", furnishing: "furnished", food: true, amenities: ["wifi", "ac", "attached_bath"], availableInDays: 0, publishedDaysAgo: 5, ratings: [[5, 4, 4, 5, 4], [4, 5, 5, 4, 4], [5, 4, 4, 4, 5]], description: "Co-living PG with AC rooms, attached bathrooms and a rooftop lounge." },
  { title: "1 RK near Hitech City", type: "room", sharing: "1rk", rent: 9000, deposit: 18000, locality: "Hitech City", gender: "anyone", furnishing: "semi", food: false, amenities: ["wifi", "parking"], availableInDays: 0, publishedDaysAgo: 6, ratings: [[5, 4, 5, 4, null], [4, 5, 4, 4, null], [5, 4, 4, 5, null]], description: "Independent 1 RK with a kitchenette, 10 minutes walk to Mindspace." },
  { title: "3 BHK Family Flat", type: "flat", sharing: "3bhk", rent: 32000, deposit: 100000, locality: "Madhapur", gender: "anyone", furnishing: "furnished", food: false, amenities: ["ac", "parking", "attached_bath"], availableInDays: 10, publishedDaysAgo: 7, ratings: [[5, 5, 5, 4, null], [4, 5, 5, 4, null], [5, 4, 4, 4, null]], description: "Gated community with pool and clubhouse. Fully furnished with appliances." },
];

/** Approximate locality centres, for map pins and "Nearest first". */
const LOCALITY_GEO: Record<string, { lat: number; lng: number }> = {
  Madhapur: { lat: 17.4483, lng: 78.3915 },
  Kondapur: { lat: 17.4615, lng: 78.3647 },
  Gachibowli: { lat: 17.4401, lng: 78.3489 },
  Kukatpally: { lat: 17.4948, lng: 78.3996 },
  "Hitech City": { lat: 17.4435, lng: 78.3772 },
};

/** Spreads listings in the same locality a few hundred metres apart. */
function demoGeo(locality: string, i: number) {
  const c = LOCALITY_GEO[locality];
  return c ? { lat: c.lat + ((i % 3) - 1) * 0.003, lng: c.lng + ((i % 2) * 2 - 1) * 0.003 } : null;
}

const RELATIONS: RatingRelation[] = ["stayed", "visited", "living", "visited"];
const REVIEWERS = ["Arjun", "Priya", "Sneha", "Vikram"];
const REVIEWS = [
  "Clean rooms and the owner responds quickly. Food is homely.",
  "Visited before deciding. Matches the photos, good location.",
  "Living here for 3 months — quiet area, easy commute.",
  "",
];

/** Writes the demo owner, listings and ratings. Returns the listings created. */
export async function seedDemoData(repos: Repositories, now = new Date()): Promise<Property[]> {
  const owner: User = {
    id: OWNER_ID,
    displayName: "Rahul",
    email: "rahul@example.com",
    phone: "+919876543210",
    photoUrl: null,
    role: "owner",
    ownerRequest: null,
    ownerRequestedAt: null,
    owner: {
      enabled: true,
      enabledAt: now,
      contactPhone: "+919876543210",
      whatsappPhone: null,
      contactMethod: "both",
      greeting: null,
      notify: { expiryReminders: true, newRating: true, weeklySummary: false },
      visitSlots: [],
    },
    createdAt: now,
    updatedAt: now,
  };
  await repos.users.createIfMissing(owner);

  const created: Property[] = [];
  for (const [i, s] of SEEDS.entries()) {
    const publishedAt = addDays(now, -s.publishedDaysAgo);
    const property = await repos.properties.create({
      ownerId: OWNER_ID,
      type: s.type,
      sharing: s.sharing,
      title: s.title,
      rent: s.rent,
      deposit: s.deposit,
      location: { city: "Hyderabad", locality: s.locality, address: "", geo: demoGeo(s.locality, i) },
      photos: demoPhotos(s.title),
      availableFor: s.gender,
      contact: { phone: owner.phone!, whatsapp: null, method: "both" },
      furnishing: s.furnishing,
      food: s.food,
      amenities: s.amenities,
      electricity: "included",
      availableFrom: s.availableInDays ? addDays(now, s.availableInDays) : null,
      description: s.description,
      status: "active",
      publishedAt,
      expiresAt: addDays(publishedAt, 15),
      availabilityConfirmedAt: null,
      viewCount: 20 + s.publishedDaysAgo * 17,
      ratingSummary: emptySummary(),
      unitId: null,
      availableBeds: null,
      adminBlocked: false,
      adminBlockReason: null,
      featuredUntil: null,
      createdAt: publishedAt,
      updatedAt: publishedAt,
    });

    const ratings: Rating[] = [];
    for (const [r, [property_, owner_, environment, value, food]] of s.ratings.entries()) {
      const userId = `demo-reviewer-${r}`;
      const scores = { property: property_, owner: owner_, environment, value, food: s.food ? food : null };
      const at = addDays(now, -r - 1);
      await repos.contacts.record({ propertyId: property.id, ownerId: OWNER_ID, userId, channel: "whatsapp", at });
      ratings.push(
        await repos.ratings.upsert({
          propertyId: property.id,
          userId,
          authorName: REVIEWERS[r % REVIEWERS.length],
          relation: RELATIONS[r % RELATIONS.length],
          scores,
          combined: combinedScore(scores),
          review: REVIEWS[r % REVIEWS.length],
          createdAt: at,
          updatedAt: at,
        }),
      );
    }
    if (ratings.length) await repos.properties.refreshRatingSummary(property.id);
    created.push(property);
  }
  return created;
}

/**
 * Sample safety badges for the in-memory demo only. Never written to a real
 * database: verified badges there must come from an admin review.
 */
export async function seedDemoSafety(repos: Repositories, listings: Property[], now = Date.now()) {
  const day = 86_400_000;
  const byTitle = new Map(listings.map((p) => [p.title, p.id]));
  const rows: { title: string; score: number; noc: [number | null, number | null, number | null]; womenFirst?: boolean }[] = [
    { title: "Girls Hostel, 3 Sharing", score: 88, noc: [now + 300 * day, now + 500 * day, now + 200 * day], womenFirst: true },
    { title: "Single Sharing PG", score: 82, noc: [now + 400 * day, now + 600 * day, now + 20 * day] },
    { title: "Single PG with AC", score: 64, noc: [now + 90 * day, null, now - 5 * day] },
    { title: "3 BHK Family Flat", score: 91, noc: [now + 700 * day, now + 700 * day, now + 700 * day] },
  ];
  for (const r of rows) {
    const id = byTitle.get(r.title);
    if (!id) continue;
    const womenFirst = { femaleCaretaker: !!r.womenFirst, guard24x7: !!r.womenFirst, wellLitAccess: !!r.womenFirst, verifiedAt: r.womenFirst ? now - 10 * day : null };
    await repos.docs<PropertySafety>(PATHS.safety).set(id, {
      healthScore: r.score,
      healthPublished: true,
      noc: { fire: r.noc[0], structural: r.noc[1], electrical: r.noc[2] },
      photosVerified: true,
      ownerKycVerified: true,
      verified: true,
      verifiedAt: now - 10 * day,
      womenFirst,
      womenFirstUntil: womenFirstUntil(womenFirst),
      hidden: false,
      hiddenReason: null,
      updatedAt: now,
    });
  }
}
