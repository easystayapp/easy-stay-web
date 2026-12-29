/**
 * Storage ports. Services depend only on these interfaces, never on a
 * database SDK. To move to another database (Postgres, MongoDB, DynamoDB…)
 * implement `Repositories` and `FileStorage` for it and register the adapter
 * in `./index.ts` — nothing else changes.
 *
 * Contract for every adapter:
 * - Accept and return domain entities from `lib/domain/types` (ids are
 *   strings, times are `Date`). Convert at the adapter boundary.
 * - `null` and missing optional values round-trip as `null`.
 * - Methods documented as atomic must be atomic in the backing store.
 */
import type { AppConfig, City, HomeContent, Page, LegalDetails, WelcomeContent } from "@/lib/domain/content";
import type { SearchFilters } from "@/lib/domain/search";
import type {
  ContactChannel,
  ContactEvent,
  DailyViews,
  ID,
  OwnerRequest,
  OwnerSettings,
  Property,
  Rating,
  SavedProperty,
  User,
  UserRole,
} from "@/lib/domain/types";

export type NewProperty = Omit<Property, "id">;
export type PropertyPatch = Partial<Omit<Property, "id" | "ownerId" | "createdAt">>;
/** `role` and the owner request are written only through `saveOwnerRequest`. */
export type UserPatch = Partial<Omit<User, "id" | "createdAt" | "role" | "ownerRequest" | "ownerRequestedAt">>;

export interface OwnerRequestWrite {
  request: OwnerRequest;
  /** Owner settings to turn on (merged over what is stored). */
  owner: OwnerSettings;
  at: Date;
}

export interface UserRepository {
  get(id: ID): Promise<User | null>;
  getMany(ids: ID[]): Promise<User[]>;
  /** Creates the user if missing; returns the stored user either way. */
  createIfMissing(user: User): Promise<User>;
  update(id: ID, patch: UserPatch): Promise<void>;
  /** Removes the user's document and everything stored on it (account deletion). Missing: no error. */
  delete(id: ID): Promise<void>;
  /**
   * Saves an owner request in one transaction: the request, the phone number
   * and owner settings (turned on). Only when no role is stored does it also
   * set role "pending" and the request time, so an approved, pending or
   * blocked role is never changed. Returns the role stored afterwards.
   */
  saveOwnerRequest(id: ID, data: OwnerRequestWrite): Promise<UserRole | null>;
}

export interface PropertyRepository {
  /** The whole listing, private contact included (with Firestore: one more read than `getPublic`). */
  get(id: ID): Promise<Property | null>;
  /**
   * The listing without its private contact, for callers that don't need the number: `contact` is
   * always `{ phone: "", whatsapp: null, method: "both" }`, whatever is stored. Finds drafts too.
   */
  getPublic(id: ID): Promise<Property | null>;
  getMany(ids: ID[]): Promise<Property[]>;
  create(data: NewProperty): Promise<Property>;
  update(id: ID, patch: PropertyPatch): Promise<void>;
  /**
   * Marks a listing "expired", atomically, only if what is stored right now is still "active",
   * past its `expiresAt` at `now`, and not tied to a room of the app (`unitId`). Returns whether it
   * was changed. Safe to call with a stale copy in hand: a listing reposted meanwhile is left alone.
   * Changes nothing a visitor sees (a listing past its date is already off every public page).
   */
  expireIfDue(id: ID, now: Date): Promise<boolean>;
  delete(id: ID): Promise<void>;
  listByOwner(ownerId: ID): Promise<Property[]>;
  /** Stores the listing's link name on a published listing (see services/slugs.ts). Touches nothing else. */
  setSlug(id: ID, slug: string): Promise<void>;
  /**
   * Ties a published listing to the room it advertises (`units/{unitId}`) and says how many of
   * its beds are free. Only for rooms EasyStay's team adds: an owner's rooms are tied by the app.
   */
  linkUnit(id: ID, unitId: ID, availableBeds: number): Promise<void>;
  /**
   * Moves every listing of `fromOwnerId` (drafts included) to `toOwnerId` in one atomic write:
   * the listing's owner and the owner on its private contact. Returns the ids moved. Used when
   * EasyStay hands the listings it added for an owner over to that owner's own account.
   */
  transferOwner(fromOwnerId: ID, toOwnerId: ID): Promise<ID[]>;
  /**
   * Candidate listings for a search: the newest `limit` live ones (status "active"; whether one
   * is past its date or blocked is for the caller to check).
   *
   * `citySpellings` narrows the read to one city: every way that city may be written on a stored
   * listing (`citySpellings` in domain/content.ts). Only listings whose city is exactly one of
   * them are returned, so `limit` counts that city's listings alone and other cities' newer ones
   * can't push them out. Empty or left out: every city's listings.
   *
   * Adapters may use the filters to narrow further, but must never drop a listing that
   * `matchesFilters` would accept. Services re-apply every filter (the city included: the
   * Firestore adapter answers with every city's listings while its city index is being built),
   * sort and paginate in memory, so a superset is always safe.
   *
   * The result can be old: the Firestore adapter keeps one read per city in the shared cache
   * until a listing of that city changes, for up to five minutes if that notice is lost (and for
   * half a minute per server when the shared cache can't hold it, as for lists over 1,000). So
   * it is for public lists only: never use it to check a listing right after changing it. Treat
   * the listings as read-only.
   */
  findCandidates(filters: SearchFilters, limit: number, citySpellings?: readonly string[]): Promise<Property[]>;
  /**
   * Called after a rating is saved. Adapters that keep the aggregate
   * themselves recompute it; with Firestore the Worker maintains `rating`
   * (after the "rating" event), so the live adapter does nothing.
   */
  refreshRatingSummary(id: ID): Promise<void>;
}

/** A rating as the website saves it: everything but the id and the Worker's `verified`. */
export type NewRating = Omit<Rating, "id" | "verified">;

export interface RatingRepository {
  get(propertyId: ID, userId: ID): Promise<Rating | null>;
  /**
   * Insert or replace the single rating for (propertyId, userId). `verified` is the Worker's:
   * a save never carries it, and the stored rating reads as not verified until the Worker has
   * checked the stay again (after the "rating" event).
   */
  upsert(rating: NewRating): Promise<Rating>;
  /** A listing's latest ratings, newest first (by `updatedAt`), 100 at most. */
  listByProperty(propertyId: ID): Promise<Rating[]>;
  listByUser(userId: ID): Promise<Rating[]>;
  /** The latest ratings across every listing, newest first (the team's review page). */
  listRecent(limit: number): Promise<Rating[]>;
  /** Removes one person's rating of a listing. Returns false when there was none. */
  delete(propertyId: ID, userId: ID): Promise<boolean>;
}

export interface ContactRepository {
  /**
   * Whether this person has contacted the listing's owner: null when not. Rely on that alone.
   * Firestore keeps only the list of listings a person contacted (`users.contacted`, which the
   * shared rules read too), so what it returns has no channels, a count of 1 and no real times;
   * only an adapter that stores each contact fills those in.
   */
  get(propertyId: ID, userId: ID): Promise<ContactEvent | null>;
  /**
   * Records a contact. Idempotent and atomic: with Firestore it adds the listing to the person's
   * `contacted` list once, however often it is called; an adapter that keeps the details creates
   * the record the first time and bumps its count and `lastAt` after that.
   */
  record(e: { propertyId: ID; ownerId: ID; userId: ID; channel: ContactChannel; at: Date }): Promise<void>;
}

/** Stays kept by the app's Manage tab (buildings, units, tenancies). Read-only for the website's server. */
export interface StayRepository {
  /**
   * True when the user is, or was, a tenant linked to a stay in the building this unit belongs
   * to: `buildings/{units/{unitId}.buildingId}.tenantUids` holds their uid. The same check as
   * `stayedAt()` in the shared rules; `tenantUids` is written by the Worker only.
   */
  stayedAt(unitId: ID, userId: ID): Promise<boolean>;
}

export interface SavedRepository {
  listByUser(userId: ID): Promise<SavedProperty[]>;
  /** Idempotent. */
  save(userId: ID, propertyId: ID, at: Date): Promise<void>;
  /** Idempotent. */
  remove(userId: ID, propertyId: ID): Promise<void>;
}

export interface ViewRepository {
  /**
   * Atomically records one view per (property, viewer, day). Returns true
   * when the view is new, in which case the day's count and the property's
   * `viewCount` are both incremented in the same operation. `day` only tells
   * one viewer's days apart; the count is kept under the UTC day of `at`, as
   * the app keeps it (and as the shared rules check it).
   */
  recordUnique(propertyId: ID, viewerKey: string, day: string, at: Date): Promise<boolean>;
  /** Views per day. `days` are UTC days, "YYYY-MM-DD" (see `utcDayKey` in lib/domain/time). */
  dailyCounts(propertyId: ID, days: string[]): Promise<DailyViews[]>;
}

/** Single-document content, keyed by name. */
export interface ContentDocs {
  app: AppConfig;
  home: HomeContent;
  welcome: WelcomeContent;
  legal: LegalDetails;
}

/**
 * Reference data and editable content (cities, home sections, pages).
 * Read on every page, so services cache it; written by the seed/migration
 * script or an admin tool.
 */
export interface ContentRepository {
  listCities(): Promise<City[]>;
  upsertCity(city: City): Promise<void>;
  deleteCity(id: string): Promise<void>;
  getDoc<K extends keyof ContentDocs>(key: K): Promise<ContentDocs[K] | null>;
  putDoc<K extends keyof ContentDocs>(key: K, value: ContentDocs[K]): Promise<void>;
  getPage(slug: string): Promise<Page | null>;
  putPage(page: Page): Promise<void>;
}

/* ------------------------------------------------------------ doc stores */

export type Where = [field: string, op: "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "array-contains", value: unknown];

export interface Query {
  where?: Where[];
  orderBy?: [field: string, dir: "asc" | "desc"];
  limit?: number;
  /** Cursor: the `orderBy` field value of the last row of the previous page. Rows sharing that value are skipped. */
  after?: unknown;
  /**
   * Walk every match in document id order, instead of `orderBy`/`after`: null for the first page,
   * then the last row's id. Ids are unique, so no row is skipped or read twice, and with only
   * `==` filters it needs no composite index.
   */
  afterId?: string | null;
}

/** Atomic numeric increment, usable as a value in `merge`/batch ops. */
export interface Increment {
  __inc: number;
}
export const inc = (n: number): Increment => ({ __inc: n });

export interface DocStore<T extends { id: string }> {
  get(id: string): Promise<T | null>;
  getMany(ids: string[]): Promise<T[]>;
  /** Replace the whole document. */
  set(id: string, data: Omit<T, "id">): Promise<void>;
  /** Create only if absent. Returns false when it already existed (idempotent creates). */
  create(id: string, data: Omit<T, "id">): Promise<boolean>;
  /** Shallow merge; `inc()` values increment atomically. */
  merge(id: string, patch: Record<string, unknown>): Promise<void>;
  delete(id: string): Promise<void>;
  query(q: Query): Promise<T[]>;
  /** How many documents match, without reading them (Firestore count aggregation). */
  count(where?: Where[]): Promise<number>;
  /** Read-modify-write in one transaction. Return `undefined` to leave the doc unchanged. */
  update<R>(id: string, fn: (current: T | null) => { next?: Omit<T, "id">; result: R }): Promise<R>;
}

export type BatchOp =
  | { op: "set"; path: string; id: string; data: Record<string, unknown> }
  | { op: "merge"; path: string; id: string; data: Record<string, unknown> }
  | { op: "delete"; path: string; id: string };

/** Collection layout for the transactional layer. All server-only (rules deny clients). */
export const PATHS = {
  userMeta: "userMeta",
  enquiries: "enquiries",
  messages: (enquiryId: string) => `enquiries/${enquiryId}/messages`,
  verifications: "verifications",
  safety: "propertySafety",
  cases: "cases",
  audit: "auditLog",
  notifications: "notifications",
  /** Owners the team added by phone, before they have an account (see services/ops/field.ts). */
  fieldOwners: "fieldOwners",
  /** `{slug}` → the listing it opens: who owns each website link name (see services/slugs.ts). */
  listingSlugs: "listingSlugs",
  /** One-time links that hand a team-added owner's listings to the account that opens them (services/ops/field-claims.ts). */
  fieldClaims: "fieldClaims",
  /** `{code}` → the property easystay.in/qr/{code} opens (services/ops/qr-codes.ts). */
  qrCodes: "qrCodes",
  /** `{what}:{uid}` → how often that person did it in the current window (../rate-limit.ts). */
  rateLimits: "rateLimits",
} as const;

export interface Repositories {
  /** Typed document store over any collection path (see `PATHS`). */
  docs<T extends { id: string }>(path: string): DocStore<T>;
  /** Several writes across collections, committed atomically. */
  batch(ops: BatchOp[]): Promise<void>;
  content: ContentRepository;
  users: UserRepository;
  properties: PropertyRepository;
  ratings: RatingRepository;
  contacts: ContactRepository;
  stays: StayRepository;
  saved: SavedRepository;
  views: ViewRepository;
}

export interface StoredFile {
  url: string;
  path: string;
}

export interface FileStat {
  size: number;
  contentType: string | null;
}

/** A short-lived URL the browser uploads to directly (no app-server hop). */
export interface PresignedUpload {
  uploadUrl: string;
  method: "PUT";
  /** Headers the browser must send with the PUT, exactly as given. */
  headers: Record<string, string>;
  path: string;
  url: string;
  expiresIn: number;
}

/**
 * Media storage port (listing photos and any future media). Objects are
 * addressed by a storage key (`path`); public URLs are always derived from
 * the key by the adapter, never accepted from clients.
 */
export interface FileStorage {
  /** Public URL for a stored object. */
  publicUrl(path: string): string;
  /** Server-side upload (used when direct uploads aren't available). */
  upload(path: string, data: Uint8Array, contentType: string): Promise<StoredFile>;
  /**
   * Direct browser upload URL, or null if this backend can't presign. With `size` (bytes), the
   * URL only accepts an upload of exactly that size: pass the size the server approved.
   */
  presignUpload(path: string, contentType: string, size?: number): Promise<PresignedUpload | null>;
  /** Object metadata, or null if it doesn't exist. */
  /** Short-lived read URL for private objects (KYC / NOC documents). */
  signedUrl?(path: string, expiresIn: number): Promise<string>;
  stat(path: string): Promise<FileStat | null>;
  delete(path: string): Promise<void>;
}
