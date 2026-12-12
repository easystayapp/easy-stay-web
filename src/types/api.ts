/**
 * API contract: JSON-safe shapes the server returns and the browser reads.
 * Dates are ISO strings. These never expose storage details, and owner
 * contact numbers only appear in `ContactInfo` (after login).
 */
import type { ListingAction, ReminderKind } from "@/lib/domain/listing";
import type {
  CaseKind,
  CaseStatus,
  CaseTarget,
  Enquiry,
  Message,
  ReportReason,
  SafetyBadge,
  Verification,
  VerificationKind,
} from "@/lib/domain/ops";
import type { OwnerStatus } from "@/lib/domain/owner";
import type { PropertyInput } from "@/lib/domain/validation";
import type {
  Amenity,
  ContactChannel,
  ContactMethod,
  ElectricityBilling,
  Furnishing,
  Gender,
  GeoPoint,
  ListingStatus,
  OwnerNotificationPrefs,
  OwnerRequest,
  PropertyType,
  RatingFactor,
  RatingRelation,
  RatingScores,
  SharingOption,
} from "@/lib/domain/types";

export interface RatingBadge {
  average: number | null;
  count: number;
}

/** Safety facts small enough for a result card. */
export interface CardSafety {
  /** Published 0–100 health score, or null. */
  healthScore: number | null;
  womenFirst: boolean;
  ownerVerified: boolean;
}

export interface PropertyCard {
  id: string;
  title: string;
  type: PropertyType;
  sharing: SharingOption;
  rent: number;
  locality: string;
  city: string;
  availableFor: Gender;
  furnishing: Furnishing | null;
  food: boolean;
  amenities: Amenity[];
  coverUrl: string | null;
  /** All photo URLs, cover first. */
  photos: string[];
  availableFrom: string | null;
  publishedAt: string | null;
  /** Last time the owner touched the listing (edit, repost or "still available"), for "Updated X ago". */
  freshAt: string | null;
  rating: RatingBadge;
  safety: CardSafety | null;
  /** Featured by EasyStay right now: listed first with a "Featured" chip. */
  featured: boolean;
}

/** A home-carousel stay (the card already carries every photo). */
export type FeaturedStay = PropertyCard;

/** Public facts about a listing's owner (never contact details: those stay behind login). */
export interface OwnerProfile {
  name: string;
  /** Average "owner" score across all their listings' ratings. */
  ownerRating: number | null;
  ratingCount: number;
  /** Live listings right now. */
  listings: number;
  /** ISO date the account was created. */
  memberSince: string | null;
}

/** A highly rated owner for the home page. */
export interface TopOwner {
  name: string;
  rating: number;
  ratingCount: number;
  listings: number;
  locality: string;
  /** Their best-rated live listing, to open from the card. */
  propertyId: string;
  coverUrl: string | null;
}

export interface PropertyDetail extends PropertyCard {
  status: ListingStatus;
  deposit: number | null;
  address: string;
  geo: GeoPoint | null;
  electricity: ElectricityBilling | null;
  description: string;
  factors: Record<RatingFactor, number | null>;
  contactChannels: ContactChannel[];
  /** "2 beds available" on a PG room managed in the app; null otherwise. */
  availableBeds: number | null;
  /** Belongs to a room in the app's Manage tab: its owner edits it in the app. */
  managedInApp: boolean;
  /** Only for the owner viewing their own blocked listing; null for everyone else. */
  adminBlockReason: string | null;
  owner: OwnerProfile;
  viewerIsOwner: boolean;
  expiresAt: string | null;
  /** Full safety badge: health score, NOC expiry, KYC, Women-First. */
  safetyDetail: SafetyBadge | null;
}

export interface SearchResponse {
  items: PropertyCard[];
  total: number;
  page: number;
  pageCount: number;
}

export interface Suggestion {
  kind: "locality" | "type" | "property";
  label: string;
  sub: string;
  query: { q: string; type?: PropertyType };
  /** Listing suggestions open the listing directly. */
  href?: string;
  /** Cover photo for listing suggestions. */
  imageUrl?: string | null;
}

export interface ContactInfo {
  channel: ContactChannel;
  phone: string;
  whatsapp: string;
  message: string;
  telUrl: string;
  whatsappUrl: string;
}

export interface RatingItem {
  id: string;
  authorName: string;
  relation: RatingRelation;
  scores: RatingScores;
  combined: number;
  review: string;
  /** "Verified tenant": lived there a month or more with rent paid, checked by EasyStay. Counts double in the average. */
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RatingsResponse {
  items: RatingItem[];
  average: number | null;
  count: number;
  factors: Record<RatingFactor, number | null>;
}

export interface MyRatingResponse {
  eligible: boolean;
  reason: string | null;
  /** Why the caller may rate: they contacted the owner, or they are (or were) a tenant linked to this place. */
  basis: "contact" | "tenant" | null;
  foodServed: boolean;
  rating: RatingItem | null;
  property: { id: string; title: string; locality: string };
}

export interface RatingInput {
  relation: RatingRelation;
  scores: Partial<Record<RatingFactor, number>>;
  review: string;
}

export interface MyRatingListItem extends RatingItem {
  property: { id: string; title: string; locality: string };
}

export interface OwnerSettingsDTO {
  enabled: boolean;
  enabledAt: string | null;
  contactPhone: string;
  whatsappPhone: string | null;
  contactMethod: ContactMethod;
  greeting: string | null;
  notify: OwnerNotificationPrefs;
}

export interface Me {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  owner: OwnerSettingsDTO | null;
  /** Where the person is in becoming an owner (see `lib/domain/owner`). */
  ownerStatus: OwnerStatus;
  /** Approved by EasyStay and owner tools on: may list and manage listings. */
  ownerToolsOn: boolean;
  /** Details sent when asking to become an owner (editable while pending). */
  ownerRequest: OwnerRequest | null;
  ownerRequestedAt: string | null;
  savedCount: number;
}

export interface ProfileUpdate {
  displayName?: string;
}

/** Asking to become an owner (also edits the details while pending). Phone: any 10-digit Indian mobile format. */
export interface OwnerRequestInput {
  name: string;
  phone: string;
  address: string;
  geo: GeoPoint | null;
}

export interface OwnerSettingsUpdate {
  contactPhone?: string;
  whatsappPhone?: string | null;
  contactMethod?: ContactMethod;
  greeting?: string | null;
  notify?: Partial<OwnerNotificationPrefs>;
}

export interface OwnerListing extends PropertyCard {
  status: ListingStatus;
  viewCount: number;
  daysLeft: number | null;
  expiresAt: string | null;
  /** Belongs to a room in the app's Manage tab: read-only on the website. */
  managedInApp: boolean;
  availableBeds: number | null;
  /** Set only when EasyStay blocked the listing; shown as "Blocked by EasyStay: {reason}". */
  adminBlockReason: string | null;
}

export interface ReminderItem {
  id: string;
  kind: ReminderKind;
  propertyId: string;
  propertyTitle: string;
  at: string;
  daysLeft: number;
}

export interface OwnerListingsResponse {
  items: OwnerListing[];
  counts: Record<ListingStatus | "total", number>;
  reminder: ReminderItem | null;
}

export interface EditableProperty {
  id: string;
  status: ListingStatus;
  contactPhone: string;
  publishedAt: string | null;
  expiresAt: string | null;
  viewCount: number;
  /** Set only when EasyStay blocked the listing; shown as "Blocked by EasyStay: {reason}". */
  adminBlockReason: string | null;
  input: PropertyInput;
}

export interface ListingActionRequest {
  action: ListingAction;
}

export interface PropertyStats {
  id: string;
  title: string;
  locality: string;
  status: ListingStatus;
  totalViews: number;
  periodViews: number;
  last7: { date: string; count: number }[];
  daysLeft: number | null;
  listingDay: number | null;
  publishedAt: string | null;
  expiresAt: string | null;
  rating: RatingBadge;
  factors: Record<RatingFactor, number | null>;
}

/* ------------------------------------------------- enquiries & chat */

export type InboxSide = "seeker" | "owner";

export interface InboxItem extends Enquiry {
  unread: number;
  counterpart: string;
}

export interface InboxResponse {
  items: InboxItem[];
  next: number | null;
}

export interface ThreadResponse {
  enquiry: Enquiry;
  side: InboxSide;
  /** Shared only after the owner accepts. */
  contact: { name: string; phone: string | null; whatsapp: string | null } | null;
}

export interface MessagesResponse {
  items: Message[];
  next: number | null;
}

export type EnquiryAction = "accept" | "decline" | "close" | "reschedule" | "propose";

/* ------------------------------------------------- reports & grievances */

export interface CaseRequest {
  kind: "report" | "grievance";
  targetType: CaseTarget;
  targetId?: string;
  reason: ReportReason;
  details?: string;
}

export interface MyCase {
  id: string;
  kind: CaseKind;
  status: CaseStatus;
  reason: ReportReason;
  details: string;
  targetType: CaseTarget;
  targetId: string;
  targetTitle: string | null;
  acknowledgeBy: number;
  resolveBy: number;
  acknowledgedAt: number | null;
  resolvedAt: number | null;
  resolution: string | null;
  createdAt: number;
  overdue: boolean;
}

/* ------------------------------------------------------ verification */

/** A submission as the owner sees it (file keys are never returned). */
export type MyVerification = Omit<Verification, "files">;

export interface VerificationRequest {
  kind: VerificationKind;
  /** Listing id for NOCs and photos; omitted for KYC. */
  subjectId?: string;
  files: string[];
  documentType?: "aadhaar" | "pan";
  /** NOC expiry (epoch ms). */
  expiresAt?: number;
}

export type DocUploadTicket =
  | { mode: "direct"; uploadUrl: string; method: "PUT"; headers: Record<string, string>; path: string; expiresIn: number }
  | { mode: "unsupported"; path: string };

export interface SavedItem {
  property: PropertyCard;
  /** False once the listing is rented, paused or expired. */
  available: boolean;
  savedAt: string;
}

/** Response to an upload request: upload straight to storage, or via the API. */
export type UploadTicket =
  | {
      mode: "direct";
      uploadUrl: string;
      method: "PUT";
      headers: Record<string, string>;
      path: string;
      url: string;
      expiresIn: number;
    }
  | { mode: "server" };

export interface UploadedPhoto {
  url: string;
  path: string;
}

/* ------------------------------------------------------------ admin overview */

/** A count, or null when that one count couldn't be run (shown as "—"). */
export type Count = number | null;

export interface AdminAttention {
  /** users.role == "pending": asked to become an owner. */
  ownerRequests: Count;
  /** planRequests: owners who tapped "Ask for Premium / Multi-user". */
  planRequests: Count;
  /** reports with status OPEN (app and web "Report this listing"). */
  openReports: Count;
  /** Web KYC queue (verifications, pending). */
  pendingVerifications: Count;
  /** Web grievance cases still open. */
  openCases: Count;
  /** Open or acknowledged cases past their 24 h / 15 day deadline. */
  overdueCases: Count;
  /** Takedown requests inside their 36 hour window. */
  takedownsOpen: Count;
}

export interface AdminOverview {
  /** When the counts were taken (ISO). They're cached for five minutes. */
  generatedAt: string;
  attention: AdminAttention;
  /** The web queues stop counting at 100. */
  queuesCapped: boolean;
  /** signedIn7d: lastSignInAt in the last 7 days (the app saves no join date). */
  people: { users: Count; owners: Count; signedIn7d: Count; blocked: Count };
  /** posted7d: publishedAt in the last 7 days, which a repost also sets. */
  /** total: every listing, whatever its status. */
  listings: { total: Count; live: Count; paused: Count; rented: Count; expired: Count; blocked: Count; posted7d: Count };
  /** total: every stay ever added, current and moved out. */
  stays: { total: Count; current: Count; linked: Count };
  plans: { active: Count; trialsEndingThisMonth: Count };
  /** Listings per city by status, the most live first. name is what listings store in `city`. */
  cities: { id: string; label: string; name: string; total: Count; live: Count; rented: Count; paused: Count; expired: Count }[];
  /** The last seven India-time days, oldest first; today is still running. */
  trend: AdminTrendDay[];
}

/**
 * One day of the overview trend, each a count of documents whose date falls on that
 * India-time day:
 *   listingsPosted   properties.publishedAt (a repost sets it again)
 *   tenantsAdded     tenancies.createdAt (when the owner added the tenant in the app)
 *   ownerRequests    users.ownerRequestedAt (kept after approval; a withdrawn request drops out)
 *   movedIn          tenancies.joinedAt (the move-in date the owner entered)
 *   movedOut         tenancies.leftAt
 *   visitsBooked     visits.createdAt
 *   listingsExpired  properties.expiresAt (a renewed listing moves to its new date)
 *   reportsFiled     reports.createdAt
 */
export interface AdminTrendDay {
  day: string;
  listingsPosted: Count;
  tenantsAdded: Count;
  ownerRequests: Count;
  movedIn: Count;
  movedOut: Count;
  visitsBooked: Count;
  listingsExpired: Count;
  reportsFiled: Count;
}

/* ------------------------------------------------------------ admin team screens */

export interface AdminOwnerRequest {
  uid: string;
  /** What they typed in the owner form. */
  name: string;
  phone: string | null;
  address: string;
  mapLink: string | null;
  /** From their account. */
  accountName: string;
  email: string | null;
  requestedAt: number | null;
  /** Their Google or Apple profile photo, https only. */
  photoUrl: string | null;
}

export interface AdminPlan { tier: string; activeUntil: number }

export interface AdminUserRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** pending | owner | admin | rejected | blocked, or null for a seeker. */
  role: string | null;
  trialEndsAt: number | null;
  plan: AdminPlan | null;
  superAdmin: boolean;
}

export interface AdminListingRow {
  id: string;
  name: string;
  city: string;
  locality: string;
  /** ACTIVE | PAUSED | EXPIRED | RENTED, as the app stores it. */
  status: string;
  rent: number | null;
  ownerId: string;
  adminBlocked: boolean;
  adminBlockReason: string | null;
  publishedAt: number | null;
  expiresAt: number | null;
  /** The listing's first photo: an http(s) link or a path on this site. */
  photo: string | null;
}

/** Owners by role, or stays: the lists stop at 200 and say so. */
export interface AdminCappedList<T> {
  items: T[];
  capped: boolean;
}

/** A tenant's stay as the owner recorded it in the app (`tenancies`). Read-only on the web. */
export interface AdminTenancyRow {
  id: string;
  name: string;
  phone: string | null;
  ownerId: string;
  ownerName: string | null;
  building: string | null;
  unit: string | null;
  bed: string | null;
  rent: number;
  deposit: number;
  joinedAt: number | null;
  leftAt: number | null;
  /** Day of the month rent is due (1–28). */
  dueDay: number | null;
  /** The tenant's EasyStay account, once they accepted the owner's invite. */
  linkedUid: string | null;
  notice: { date: number; byTenant: boolean; confirmed: boolean } | null;
  /** Months ("202612") not marked paid, newest first. Current stays only. */
  unpaid: string[];
  endReason: string | null;
}

export interface AdminPlanPayment {
  id: string;
  tier: string;
  months: number;
  amount: number;
  utr: string | null;
  paidOn: number;
  activeUntil: number;
  by: string;
}

export interface AdminUserDetail {
  user: AdminUserRow & { ownerRequest: AdminOwnerRequest | null; rejectReason: string | null; banned: boolean };
  listings: AdminListingRow[];
  payments: AdminPlanPayment[];
  planRequest: { tier: string; createdAt: number | null } | null;
}

export interface AdminPlanRequest {
  uid: string;
  tier: string;
  name: string;
  phone: string | null;
  createdAt: number | null;
  role: string | null;
  current: AdminPlan | null;
  /** The owner's free premium end, if the Worker has set it. */
  trialEndsAt: number | null;
  /**
   * waiting: not activated yet. clearing: activated, and the Worker tells the owner and removes the
   * request within 15 minutes. activated: activated, but the request stays until the owner withdraws it.
   */
  state: "waiting" | "clearing" | "activated";
  /** When this console last activated the owner's plan. */
  activatedAt: number | null;
}

/** GET /api/admin/users/{uid}/plan: what the activation form works its dates out from. */
export interface AdminPlanContext {
  role: string | null;
  /** A verified owner (role owner or admin): the only people a plan can be activated for. */
  owner: boolean;
  /** Null until the Worker has started the trial. */
  trialEndsAt: number | null;
  plan: AdminPlan | null;
  activatedAt: number | null;
}

export interface AdminReportGroup {
  propertyId: string;
  listing: AdminListingRow | null;
  count: number;
  latestAt: number;
  reports: { id: string; reason: string; text: string; createdAt: number }[];
}
