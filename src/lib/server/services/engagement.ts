/** Seeker-side engagement: contacting owners, rating, saving. */
import type {
  ContactInfo,
  MyRatingListItem,
  MyRatingResponse,
  RatingInput,
  RatingsResponse,
  SavedItem,
} from "@/types/api";
import { DomainError } from "@/lib/domain/errors";
import { firstName } from "@/lib/domain/format";
import { isPubliclyVisible } from "@/lib/domain/listing";
import { combinedScore, summarize, validateScores } from "@/lib/domain/rating";
import { CONTACT_CHANNELS, RATING_RELATIONS, type ContactChannel, type Property } from "@/lib/domain/types";
import type { AuthUser } from "../auth";
import type { Repositories } from "../repositories";
import { DAY_MS, enforceLimit } from "../rate-limit";
import { greeting } from "./content";
import { sendEvent } from "./events";
import { contactChannelsFor, factorAverages, toCard, toRatingItem } from "./mappers";
import { assertActive } from "./ops/guard";
import { isHiddenListing } from "./properties";
import { getUser } from "./users";
import { cachedRead, TAGS } from "../cache";

const GONE = "This property is no longer available.";

/** The live listing with its private contact (the number is what the caller is after). */
async function loadVisible(repos: Repositories, id: string): Promise<Property> {
  const p = await repos.properties.get(id);
  if (!p || !isPubliclyVisible(p)) throw new DomainError("not_found", GONE);
  return p;
}

/** A listing where the number isn't needed: no read of its private contact. */
async function loadPublic(repos: Repositories, id: string): Promise<Property> {
  const p = await repos.properties.getPublic(id);
  if (!p) throw new DomainError("not_found", "This property no longer exists.");
  return p;
}

/**
 * How many owners one person may newly contact in a day (IST). Each first contact reveals a
 * number and sends the owner a notification, so this is what stops numbers being harvested and
 * owners being spammed. Opening a number already revealed doesn't count.
 */
export const CONTACTS_PER_DAY = 40;
const TOO_MANY_CONTACTS = "You've contacted a lot of owners today. Try again tomorrow.";

/* ------------------------------------------------------------- contact */

/**
 * Reveals the owner's number to a logged-in seeker and records the contact,
 * which is one of the two things that later allow rating the property (see `eligibility`).
 */
export async function contactOwner(
  repos: Repositories,
  auth: AuthUser,
  propertyId: string,
  channel: unknown,
): Promise<ContactInfo> {
  if (!CONTACT_CHANNELS.includes(channel as ContactChannel)) {
    throw new DomainError("invalid_input", "Choose call or WhatsApp.");
  }
  await assertActive(repos, auth);
  const p = await loadVisible(repos, propertyId);
  const mine = auth.uid === p.ownerId;
  const [owner, hidden, before] = await Promise.all([
    repos.users.get(p.ownerId),
    isHiddenListing(repos, p.id),
    mine ? null : repos.contacts.get(p.id, auth.uid),
  ]);
  // A listing EasyStay hid gives its number to nobody but its owner.
  if (hidden && !mine) throw new DomainError("not_found", GONE);
  if (!contactChannelsFor(p).includes(channel as ContactChannel)) {
    throw new DomainError("forbidden", "The owner prefers a different contact method.");
  }
  // `||`, not `??`: an empty number in the owner's settings must not hide the listing's own.
  const phone = owner?.owner?.contactPhone || p.contact.phone;
  const whatsapp = p.contact.whatsapp || owner?.owner?.whatsappPhone || phone;
  const message = owner?.owner?.greeting || (await greeting(repos, p.type));

  if (!mine) {
    // A number this person hasn't had before: counted against the day's cap before it is given.
    if (!before) await enforceLimit(repos, `contact:${auth.uid}`, CONTACTS_PER_DAY, DAY_MS, TOO_MANY_CONTACTS);
    await repos.contacts.record({
      propertyId: p.id,
      ownerId: p.ownerId,
      userId: auth.uid,
      channel: channel as ContactChannel,
      at: new Date(),
    });
    // Tells the owner about the enquiry, once: opening the number again is not a new one.
    if (!before) sendEvent(auth, { type: "contact", id: p.id });
  }
  return {
    channel: channel as ContactChannel,
    phone,
    whatsapp,
    message,
    telUrl: `tel:${phone}`,
    whatsappUrl: `https://wa.me/${whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`,
  };
}

/* -------------------------------------------------------------- ratings */

/** A listing's public ratings, through the shared cache until a rating or the listing changes. */
export function listRatings(repos: Repositories, propertyId: string): Promise<RatingsResponse> {
  return cachedRead(
    { key: ["ratings", "v1", propertyId], tags: [TAGS.ratings(propertyId), TAGS.listing(propertyId)], revalidate: 3600 },
    () => readRatings(repos, propertyId),
  );
}

async function readRatings(repos: Repositories, propertyId: string): Promise<RatingsResponse> {
  const p = await loadPublic(repos, propertyId);
  // The latest ones, newest first (the adapter sorts before it cuts the list off).
  const ratings = await repos.ratings.listByProperty(propertyId);
  ratings.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  // The Worker writes `properties.rating` after each "rating" event. Until it has (or if the event
  // was lost), count from the reviews themselves, as the app does (`RatingSummary.from(reviews)`),
  // so a new rating never shows as "No ratings yet" with the review listed underneath.
  const summary = p.ratingSummary.count >= ratings.length ? p.ratingSummary : summarize(ratings);
  return {
    items: ratings.map(toRatingItem),
    average: summary.average,
    count: summary.count,
    factors: factorAverages({ ...p, ratingSummary: summary }),
  };
}

export const NOT_ELIGIBLE =
  "Only people who contacted the owner through EasyStay, and tenants linked to this place in the EasyStay app, can rate it.";

/**
 * Who may rate, as in the shared rules: someone who contacted the owner (`users.contacted`), or a
 * tenant linked to a stay in the listing's building, now or before (`stayedAt`). "Verified tenant"
 * is not a condition here: the Worker marks those ratings afterwards.
 */
async function eligibility(
  repos: Repositories,
  auth: AuthUser,
  p: Property,
): Promise<{ reason: string | null; basis: MyRatingResponse["basis"] }> {
  if (p.ownerId === auth.uid) return { reason: "You can't rate your own property.", basis: null };
  const [contact, stayed] = await Promise.all([
    repos.contacts.get(p.id, auth.uid),
    p.unitId ? repos.stays.stayedAt(p.unitId, auth.uid) : false,
  ]);
  if (stayed) return { reason: null, basis: "tenant" };
  if (contact) return { reason: null, basis: "contact" };
  return { reason: NOT_ELIGIBLE, basis: null };
}

export async function getMyRating(repos: Repositories, auth: AuthUser, propertyId: string): Promise<MyRatingResponse> {
  const p = await loadPublic(repos, propertyId);
  const [{ reason, basis }, rating] = await Promise.all([eligibility(repos, auth, p), repos.ratings.get(p.id, auth.uid)]);
  return {
    eligible: !reason,
    reason,
    basis,
    foodServed: p.food,
    rating: rating ? toRatingItem(rating) : null,
    property: { id: p.id, title: p.title, locality: p.location.locality },
  };
}

export async function upsertRating(
  repos: Repositories,
  auth: AuthUser,
  propertyId: string,
  body: RatingInput,
): Promise<MyRatingResponse> {
  // Ratings stay with a property across reposts, so rented/expired listings can still be rated.
  const p = await loadPublic(repos, propertyId);
  const { reason } = await eligibility(repos, auth, p);
  if (reason) throw new DomainError("not_eligible", reason);
  if (!RATING_RELATIONS.includes(body?.relation)) {
    throw new DomainError("invalid_input", "Tell us how you know this place.", { relation: "required" });
  }
  const scores = validateScores(body.scores ?? {}, p.food);
  const [user, existing] = await Promise.all([getUser(repos, auth), repos.ratings.get(p.id, auth.uid)]);
  const now = new Date();
  // No `verified` here: the Worker decides it after the "rating" event below.
  await repos.ratings.upsert({
    propertyId: p.id,
    userId: auth.uid,
    authorName: firstName(user.displayName || "Member"),
    relation: body.relation,
    scores,
    combined: combinedScore(scores),
    review: typeof body.review === "string" ? body.review.trim().slice(0, 1000) : "",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  });
  await repos.properties.refreshRatingSummary(p.id);
  // The Worker recomputes the listing's stars and tells the owner.
  sendEvent(auth, { type: "rating", id: p.id });
  return getMyRating(repos, auth, propertyId);
}

export async function listMyRatings(repos: Repositories, auth: AuthUser): Promise<MyRatingListItem[]> {
  const ratings = await repos.ratings.listByUser(auth.uid);
  const props = new Map((await repos.properties.getMany(ratings.map((r) => r.propertyId))).map((p) => [p.id, p]));
  return ratings
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .map((r) => {
      const p = props.get(r.propertyId);
      return {
        ...toRatingItem(r),
        property: { id: r.propertyId, title: p?.title ?? "Removed listing", locality: p?.location.locality ?? "" },
      };
    });
}

/* ---------------------------------------------------------------- saved */

export async function listSaved(repos: Repositories, auth: AuthUser): Promise<SavedItem[]> {
  const saved = await repos.saved.listByUser(auth.uid);
  const props = new Map((await repos.properties.getMany(saved.map((s) => s.propertyId))).map((p) => [p.id, p]));
  const now = new Date();
  return saved
    .filter((s) => props.has(s.propertyId))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .map((s) => {
      const p = props.get(s.propertyId)!;
      // A listing EasyStay blocked (often for its photos) keeps none of its photos here.
      const card = p.adminBlocked ? { ...toCard(p), coverUrl: null, photos: [] } : toCard(p);
      return { property: card, available: isPubliclyVisible(p, now), savedAt: s.createdAt.toISOString() };
    });
}

export async function listSavedIds(repos: Repositories, auth: AuthUser): Promise<string[]> {
  return (await repos.saved.listByUser(auth.uid)).map((s) => s.propertyId);
}

export async function saveProperty(repos: Repositories, auth: AuthUser, propertyId: string): Promise<void> {
  await loadPublic(repos, propertyId);
  await repos.saved.save(auth.uid, propertyId, new Date());
}

export async function unsaveProperty(repos: Repositories, auth: AuthUser, propertyId: string): Promise<void> {
  await repos.saved.remove(auth.uid, propertyId);
}
