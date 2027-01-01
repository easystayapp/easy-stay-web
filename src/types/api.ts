/**
 * API contract: JSON-safe shapes the server returns and the browser reads.
 * Dates are ISO strings. These never expose storage details, and owner
 * contact numbers only appear in `ContactInfo` (after login).
 */
import type { HomeContent, WelcomeContent } from "@/lib/domain/content";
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
import type { PlanCatalog } from "@/lib/domain/plan-catalog";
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
  /** Verified by EasyStay: the green tick beside the name. */
  verified: boolean;
}

export interface PropertyCard {
  id: string;
  /** The name in its website link (/properties/{slug}); null until it has one, then link by id. */
  slug: string | null;
  /** On a list's card for a property's room: the property's own link name, which its page is shown under. */
  propertySlug?: string | null;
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
  /** "Room 102" when the listing is one room of a property (`title` is then the property's name); null otherwise. */
  room: string | null;
  /** In a list where a property's rooms share one card: how many rooms it stands for, and their rents. Null elsewhere. */
  rooms: { count: number; rentFrom: number; rentTo: number } | null;
  /** How the owner takes enquiries. The number itself is only in `ContactInfo`, after login. */
  contactChannels: ContactChannel[];
}

/** One room or flat of a property, as anyone may see it: never who lives there. */
export interface RoomOption {
  /** 0 = ground floor. */
  floor: number;
  /** "Room 101", "Flat A-102". */
  name: string;
  sharing: SharingOption;
  /** full: every bed is taken. closed: not offered online now. */
  status: "available" | "full" | "closed";
  /** Only while it is available; null otherwise. */
  rent: number | null;
  /** How many of its beds are free; null when it is let whole, or not available. */
  freeBeds: number | null;
  /** When it can be moved into (ISO date); null for now, or when it is not available. */
  availableFrom: string | null;
  /** Its listing, to open it; null unless it is available. */
  listingId: string | null;
}

/** A property with nothing online: what it is and where, never a number, rent or street address. */
export interface PropertyPlace {
  id: string;
  name: string;
  /** "Madhapur, Hyderabad". */
  place: string;
  /** The city as search knows it. */
  city: string;
  photos: string[];
  /** "Women only", "Food included", "Wi-Fi", … */
  facts: string[];
  rooms: RoomOption[];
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
  /** That listing's link names, as on a card. */
  slug: string | null;
  propertySlug: string | null;
  coverUrl: string | null;
}

/** What the home page lists for one city. */
export interface HomeFeed {
  latest: PropertyCard[];
  /** Only listings whose stars show on their cards, best first. */
  topRated: PropertyCard[];
  owners: TopOwner[];
  featured: FeaturedStay[];
}

/** "More stays in {area}" under a listing. */
export interface SimilarStaysResponse {
  items: PropertyCard[];
  /** The locality, or the city when the locality has too few. */
  area: string;
}

export interface PropertyDetail extends PropertyCard {
  status: ListingStatus;
  deposit: number | null;
  address: string;
  geo: GeoPoint | null;
  electricity: ElectricityBilling | null;
  description: string;
  factors: Record<RatingFactor, number | null>;
  /** "2 beds available" on a PG room managed in the app; null otherwise. */
  availableBeds: number | null;
  /** Belongs to a room in the app's Manage tab: its owner edits it in the app. */
  managedInApp: boolean;
  /** When the owner takes visits ("10-12"), in the app's order. Empty: the listing takes no visit requests. */
  visitSlots: string[];
  /** The owner's uid (already public on the listing in Firestore): a visit request names it. */
  ownerId: string;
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
  /** When the owner takes visits ("10-12"); copied onto their listings. */
  visitSlots: string[];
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
  /** Replaces the owner's visit times, and those on every listing of theirs. */
  visitSlots?: string[];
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
  /** The name in its website link; null for a draft. */
  slug: string | null;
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
  slug: string | null;
  title: string;
  /** The property the listing is a room of (its own name and link, without the room), or the listing itself. */
  property: { name: string; slug: string | null };
  locality: string;
  status: ListingStatus;
  totalViews: number;
  last30Views: number;
  last7: { date: string; count: number }[];
  /** Null when it isn't live or has no end date. */
  daysLeft: number | null;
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
  /** planRequests: owners who tapped "Ask for Premium / Pro". */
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
  /** When the counts were taken (ISO). They're cached for five minutes, per range. */
  generatedAt: string;
  /** The period the windowed figures and the trend cover: the last 7, 28 or 90 India-time days. */
  days: 7 | 28 | 90;
  /** One trend point per day (7 and 28 days) or per week (90 days: 13 weeks, the last ending today). */
  bucket: "day" | "week";
  attention: AdminAttention;
  /** The web queues stop counting at 100. */
  queuesCapped: boolean;
  /** signedInInRange: lastSignInAt in the last `days` days (the app saves no join date). */
  people: { users: Count; owners: Count; signedInInRange: Count; blocked: Count };
  /** postedInRange: publishedAt in the last `days` days, which a repost also sets. */
  /** total: every listing, whatever its status. */
  listings: { total: Count; live: Count; paused: Count; rented: Count; expired: Count; blocked: Count; postedInRange: Count };
  /** total: every stay ever added, current and moved out. */
  stays: { total: Count; current: Count; linked: Count };
  plans: { active: Count; trialsEndingThisMonth: Count };
  /** Listings per city by status, the most live first. name is what listings store in `city`. */
  cities: { id: string; label: string; name: string; total: Count; live: Count; rented: Count; paused: Count; expired: Count }[];
  /** One entry per `bucket`, oldest first; the last one runs to today and is still counting. */
  trend: AdminTrendDay[];
}

/** What the sidebar's queue badges need (GET /api/admin/overview/attention), without the rest of the overview. */
export type AdminAttentionCounts = Pick<AdminOverview, "attention" | "queuesCapped" | "generatedAt">;

/**
 * One point of the overview trend: a day, or a week (seven days from `day`) when the overview's
 * bucket is "week". Each is a count of documents whose date falls inside it, in India time:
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
  /** The first India-time day the point covers, "YYYY-MM-DD". */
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
  /**
   * The owner request: pending | owner | admin | rejected | blocked, or null. Never "caretaker" or
   * "tenant": those come from buildings and stays (see AdminAccess).
   */
  role: string | null;
  trialEndsAt: number | null;
  plan: AdminPlan | null;
  superAdmin: boolean;
}

/** The role the console shows a person as (worked out, not stored: see services/ops/access.ts). */
export type AdminAccess = "seeker" | "tenant" | "caretaker" | "owner" | "superAdmin";

export interface AdminUserWithAccess extends AdminUserRow {
  access: AdminAccess;
  /** The profile is still here but its Firebase sign-in is gone, so nobody can use it. False when that couldn't be checked. */
  signInDeleted: boolean;
  /** Stopped from asking to be an owner: role "blocked", but never an owner (userMeta.requestsStopped). */
  requestsStopped: boolean;
  /** Listed as a caretaker, but every owner's plan that lets them work has run out (buildings.teamUntil). */
  caretakerPaused: boolean;
  /** Listed as a caretaker and linked to a live stay too: data from before the two were kept apart. */
  alsoTenant: boolean;
  /** An owner or super admin who is also listed as a caretaker on someone else's building. */
  alsoCaretaker: boolean;
}

/** A row of the All users table. */
export interface AdminUserListRow extends AdminUserWithAccess {
  /** When the account was made (users.createdAt, else its first known sign-in). */
  joinedAt: number | null;
  lastSignInAt: number | null;
  banned: boolean;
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

/** All users. `rolesCapped`: there were too many buildings or live stays to read, so some roles may be off. */
export interface AdminUserList extends AdminCappedList<AdminUserListRow> {
  rolesCapped: boolean;
}

/** A tenant's stay as the owner recorded it in the app (`tenancies`). Read-only on the web. */
export interface AdminTenancyRow {
  id: string;
  name: string;
  phone: string | null;
  ownerId: string;
  ownerName: string | null;
  buildingId: string | null;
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
  voided: boolean;
  corrected: boolean;
}

export interface AdminUserDetail {
  user: AdminUserWithAccess & { ownerRequest: AdminOwnerRequest | null; rejectReason: string | null; banned: boolean };
  listings: AdminListingRow[];
  payments: AdminPlanPayment[];
  planRequest: { tier: string; createdAt: number | null } | null;
  /** The last time the team moved the paid plan's end date (cleared by the next activation). */
  planChange: { at: number; by: string; byName: string | null; reason: string; from: number; to: number } | null;
  /** Caretakers across the owner's buildings, and until when they may work (buildings.teamUntil, the Worker's; the latest). */
  team: { caretakers: number; until: number | null };
  /** Other owners' buildings this person is listed on as a caretaker; empty if none. */
  caretakerOf: AdminCaretakerOf[];
}

/** A building someone looks after for its owner. Paused once `teamUntil` (0 when never set) has passed. */
export interface AdminCaretakerOf {
  buildingId: string;
  name: string;
  ownerId: string;
  ownerName: string | null;
  teamUntil: number;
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

/** GET /api/admin/plans: the plan catalog and who last saved it. */
export interface AdminPlanCatalog {
  catalog: PlanCatalog;
  /** Null while the catalog has never been saved (the built-in defaults apply). */
  updatedAt: number | null;
  updatedBy: { uid: string; name: string | null } | null;
}

export interface AdminReportGroup {
  propertyId: string;
  listing: AdminListingRow | null;
  count: number;
  latestAt: number;
  reports: { id: string; reason: string; text: string; createdAt: number }[];
}

/** An owner's PG or building, with the counts the owner's own dashboard shows (admin, read-only). */
export interface AdminBuildingRow {
  id: string;
  name: string;
  /** PG | HOSTEL | APARTMENT…, as the app stores it. */
  kind: string;
  city: string;
  locality: string;
  ownerId: string;
  ownerName: string | null;
  ownerPhone: string | null;
  ownerRole: string | null;
  ownerPlan: AdminPlan | null;
  ownerTrialEndsAt: number | null;
  /** Caretakers who accepted, and email invites still waiting. */
  caretakers: number;
  invites: number;
  /** Until when caretakers may work (the Worker's). */
  teamUntil: number;
  rooms: number;
  spaces: number;
  occupied: number;
  /** Live online. */
  toLet: number;
  /** Free and not online. */
  vacant: number;
  staying: number;
  /** Tenants using the EasyStay app. */
  onApp: number;
  unpaidTenants: number;
  /** Everything the tenants staying owe, earlier months included. */
  unpaidAmount: number;
  /** This month, in rupees: due and received. */
  expected: number;
  collected: number;
  openComplaints: number;
  /** Open, and the tenant spoke last. */
  waitingComplaints: number;
  listings: number;
  liveListings: number;
  blockedListings: number;
  createdAt: number;
}

export interface AdminRoomSpace {
  key: string;
  name: string;
  /** occupied | toLet | vacant */
  status: string;
  tenancyId: string | null;
  tenant: string | null;
}

export interface AdminRoom {
  id: string;
  name: string;
  floor: number;
  type: string;
  rent: number;
  listingId: string | null;
  spaces: AdminRoomSpace[];
}

export interface AdminComplaintRow {
  id: string;
  category: string;
  /** OPEN | IN_PROGRESS | RESOLVED */
  status: string;
  text: string | null;
  aboutCaretaker: boolean;
  tenant: string | null;
  room: string | null;
  createdAt: number;
  updatedAt: number;
  resolvedAt: number | null;
  /** Open, and the tenant spoke last: the owner owes an answer. */
  waiting: boolean;
}

/** GET /api/admin/buildings/{id} */
export interface AdminBuildingDetail {
  building: AdminBuildingRow & {
    gender: string;
    food: boolean;
    address: string;
    photo: string | null;
    floors: { floor: number; rooms: number }[];
    /** Rent this month that's due but not marked paid, and what earlier months still owe. */
    pending: number;
    overdue: number;
    month: string;
  };
  caretakers: { uid: string; name: string }[];
  invites: string[];
  rooms: AdminRoom[];
  tenants: AdminTenancyRow[];
  pastTenants: number;
  complaints: AdminComplaintRow[];
  listings: AdminListingRow[];
}

/* ---------------------------------------------------------- payments & revenue */

/** One planPayments record with the names the ledger shows. */
export interface AdminRevenuePayment {
  id: string;
  uid: string;
  ownerName: string | null;
  ownerPhone: string | null;
  tier: string;
  months: number;
  /** Whole rupees; 0 for a plan given free. */
  amount: number;
  utr: string | null;
  /** 00:00 India time on the day it was paid. */
  paidOn: number;
  activeUntil: number;
  /** Who recorded it. */
  by: string;
  byName: string | null;
  at: number;
  /** Recorded by mistake: still listed, counted in no total. */
  voided: boolean;
  /** Corrections, voids and restores, oldest first. Its length is the `seen` a change sends back. */
  history: AdminPaymentChange[];
}

export interface AdminPaymentChange {
  kind: "correct" | "void" | "restore";
  at: number;
  by: string;
  byName: string | null;
  reason: string;
  /** For a correction: the fields that changed, before and after (amount, utr, paidOn). */
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** Money received in one India-time month, by the plan it paid for. */
export interface AdminRevenueMonth {
  /** "YYYY-MM" */
  month: string;
  start: number;
  premium: number;
  multi: number;
  /** A record whose plan isn't Premium or Pro. */
  other: number;
  payments: number;
}

export interface AdminRevenueTotal {
  total: number;
  payments: number;
}

/** An owner whose paid plan ends soon or ended lately. */
export interface AdminPlanHolder {
  uid: string;
  name: string;
  phone: string | null;
  role: string | null;
  tier: string;
  activeUntil: number;
  /** What users.plan kept about the latest payment, when the console recorded it. */
  lastAmount: number | null;
  lastMonths: number | null;
  lastPaidOn: number | null;
  /** The tier of an open plan request, if they asked again in the app. */
  asked: string | null;
}

/** An owner whose free premium ends soon, with no paid plan running. */
export interface AdminTrialHolder {
  uid: string;
  name: string;
  phone: string | null;
  role: string | null;
  trialEndsAt: number;
  asked: string | null;
}

/** GET /api/admin/revenue */
export interface AdminRevenue {
  now: number;
  /** The last 12 India-time months, oldest first, this month last. */
  months: AdminRevenueMonth[];
  thisMonth: AdminRevenueTotal & { label: string };
  lastMonth: AdminRevenueTotal & { label: string };
  financialYear: AdminRevenueTotal & { label: string };
  twelveMonths: AdminRevenueTotal;
  /** Owners with a paid plan that hasn't ended, by tier. */
  active: { tier: string; label: string; owners: number; monthly: number; unpriced: number; notStarted: number }[];
  /** Plans ending in the next 30 days, soonest first. */
  ending: AdminPlanHolder[];
  /** Plans that ended in the last 30 days and weren't renewed, latest first. */
  ended: AdminPlanHolder[];
  /** Free premium ending in the next 30 days, soonest first. */
  trials: AdminTrialHolder[];
  /** When the next free premium after those ends. */
  nextTrialEnd: number | null;
  /** Every payment paid on or after the first of the 12 months, newest first, voided ones included. */
  payments: AdminRevenuePayment[];
  capped: boolean;
}

/* ------------------------------------------------------------------ QR codes */

/** What a QR code opens: a building with its rooms, or a single listing. */
export interface QrTarget {
  kind: "building" | "listing";
  id: string;
}

export interface QrProperty extends QrTarget {
  name: string;
  /** "Madhapur, Hyderabad". */
  place: string;
  ownerName: string | null;
  /** Added by the team and not handed over yet: it is managed under Add properties. */
  team: boolean;
}

export interface QrPropertyList {
  items: QrProperty[];
  capped: boolean;
}

export interface QrRow {
  code: string;
  /** The link the QR code holds. Not the property's website link. */
  url: string;
  /** batch: made blank and assigned later. property: made for its property's To-Let board. */
  source: "batch" | "property";
  batch: string | null;
  label: string;
  createdAt: number;
  assignedAt: number | null;
  /** Null while the code is blank. */
  target: QrTarget | null;
  /** Null while the code is blank, or when its property was deleted. */
  property: QrProperty | null;
}

export interface QrDetail extends QrRow {
  /** The page a scan opens now; null when there is none (blank, deleted, or no room online). */
  opens: string | null;
}

export interface QrList {
  items: QrRow[];
  capped: boolean;
}

export interface QrBatch {
  batch: string;
  codes: string[];
}

/** A property's QR link. */
export interface QrLink {
  code: string;
  url: string;
}

/* ------------------------------------------------- admin: properties the team adds */

/** An owner the team added by phone. They have no account until `linkedUid` is set (handover). */
export interface FieldOwnerRow {
  id: string;
  name: string;
  /** E.164. */
  phone: string;
  whatsapp: string | null;
  email: string | null;
  address: string;
  note: string;
  createdAt: number;
  listings: number;
  liveListings: number;
  /** The owner's own EasyStay account, once their listings were handed over to it. */
  linkedUid: string | null;
  linkedAt: number | null;
  /** A claim link that is out and still works; null when there is none (the link itself is shown only once, when made). */
  claim: { createdAt: number; expiresAt: number } | null;
}

/** A claim link just made: shown once, since only its fingerprint is stored. */
export interface FieldClaimLink {
  url: string;
  expiresAt: number;
}

/** What the claim page shows before the owner signs in. */
export interface ClaimPreview {
  /** open: can be claimed. used: already claimed. expired, or invalid (unknown, cancelled or replaced). */
  status: "open" | "used" | "expired" | "invalid";
  /** Only when open. */
  ownerName: string | null;
  /** The last two digits of the mobile number to confirm ("••••••••10"). */
  phoneHint: string | null;
  listings: { id: string; title: string; locality: string; city: string; coverUrl: string | null }[];
  expiresAt: number | null;
}

/** A listing the team added for an owner. */
export interface FieldListingRow {
  id: string;
  /** The name in its website link; null only if it could not be given one. */
  slug: string | null;
  /** The FieldOwnerRow it was added for. */
  fieldOwnerId: string;
  ownerName: string;
  title: string;
  type: PropertyType;
  sharing: SharingOption;
  locality: string;
  city: string;
  rent: number;
  availableFor: Gender;
  furnishing: Furnishing | null;
  food: boolean;
  amenities: Amenity[];
  status: ListingStatus;
  daysLeft: number | null;
  expiresAt: string | null;
  coverUrl: string | null;
  viewCount: number;
  /** Green tick on the public site. */
  verified: boolean;
  /** Now in the owner's own account: the team can no longer change it here. */
  handedOver: boolean;
  adminBlockReason: string | null;
}

/** A listing as the admin console edits it. */
export interface AdminListingEdit {
  editable: EditableProperty;
  /** Why it can't be changed here (a room of a property, or one the team added); null when it can. */
  locked: string | null;
  /** Where a locked listing is changed instead (an admin console path), when that is known. */
  manageHref: string | null;
  /** Shown first in its locality until then (ms); null when not featured now. */
  featuredUntil: number | null;
  /** Whether the signed-in admin may feature it (super admins only). */
  canFeature: boolean;
  owner: { id: string; name: string; phone: string };
}

/** What the team may change on a person's account. */
export interface AdminAccountEdit {
  id: string;
  name: string;
  phone: string | null;
  /** Null for someone who never had owner tools. */
  owner: { enabled: boolean; contactPhone: string; whatsappPhone: string | null } | null;
}

export interface AdminCity {
  id: string;
  /** Stored on each listing in the city: fixed once the city is made. */
  name: string;
  label: string;
  state: string;
  localities: string[];
  popular: string[];
  order: number;
  active: boolean;
  listings: number;
  isDefault: boolean;
}
export interface AdminCities {
  items: AdminCity[];
}

/** A room of an owner's own property, as the admin console edits it. Codes are the app's (PG_HOSTEL, SHARING_2…). */
export interface OwnerRoomEdit {
  id: string;
  floor: number;
  number: string;
  name: string;
  type: "PG_HOSTEL" | "ROOM" | "FLAT";
  size: string;
  rent: number;
  deposit: number | null;
  listing: { id: string; status: string; blocked: boolean } | null;
  beds: {
    key: string;
    /** Offered online now. */
    toLet: boolean;
    /** Set while someone lives there; `tenant` is null if their record is missing. */
    tenancyId: string | null;
    tenant: { id: string; name: string; phone: string; rent: number; deposit: number; joinedAt: number; dueDay: number | null; linked: boolean; noticeDate: number | null } | null;
  }[];
}

export interface OwnerBuildingEdit {
  /** Only a super admin may change an owner's property. */
  canEdit: boolean;
  building: {
    id: string;
    ownerId: string;
    ownerName: string;
    name: string;
    kind: "PG" | "FLATS";
    city: string;
    locality: string;
    houseNumber: string;
    landmark: string;
    pinCode: string;
    gender: "MALE" | "FEMALE" | "ANYONE";
    furnishing: "FURNISHED" | "SEMI" | "UNFURNISHED" | null;
    food: boolean;
    amenities: ("WIFI" | "AC" | "PARKING" | "ATTACHED_BATH")[];
    electricity: "INCLUDED" | "METERED" | "FIXED" | null;
    description: string;
    showWhenFull: boolean;
    photos: number;
  };
  floors: { floor: number; rooms: OwnerRoomEdit[] }[];
  /** Tenants who moved out, newest first. */
  former: { id: string; name: string; phone: string; room: string; leftAt: number }[];
}

/** The site text the team edits: the Help and About pages, and the WhatsApp opening messages. */
export interface AdminSiteContent {
  pages: { slug: string; title: string; intro: string | null; sections: { anchor: string | null; heading: string | null; paragraphs: string[]; items: string[] }[] }[];
  greetings: Record<PropertyType, string>;
  /** The home page's sections and the sign-in welcome cards. */
  home: HomeContent;
  welcome: WelcomeContent;
  /**
   * The blanks of the terms, privacy and delete-account pages. `example` is the placeholder the
   * page shows while `value` is empty; `fixed` ones are written into the code and can't change here.
   */
  legal: { canEdit: boolean; items: { key: string; label: string; example: string; value: string; fixed: boolean }[] };
}

/** A visit a seeker asked for, as the team sees it. */
export interface AdminVisit {
  id: string;
  propertyId: string;
  propertyName: string;
  ownerId: string;
  ownerName: string | null;
  seekerId: string;
  seekerName: string;
  seekerPhone: string;
  /** Midnight of the visit day, and the hours as "10-12". */
  date: number;
  slot: string;
  note: string;
  /** REQUESTED | ACCEPTED | …, as the app stores it. */
  status: string;
  /** Who moved it last. */
  lastBy: "seeker" | "owner";
  createdAt: number;
}

export interface AdminVisits {
  items: AdminVisit[];
  /** True when only the latest were fetched and older ones exist. */
  capped: boolean;
}

/** One person's rating of a listing, as the team sees it. */
export interface AdminReview {
  propertyId: string;
  userId: string;
  /** Null when the listing has since been deleted. */
  listingName: string | null;
  city: string | null;
  authorName: string;
  relation: string;
  /** Average of the rated factors, 1 to 5. */
  combined: number;
  review: string;
  verified: boolean;
  at: number;
}

export interface AdminReviews {
  items: AdminReview[];
  /** True when only the latest were fetched and older ones exist. */
  capped: boolean;
  canDelete: boolean;
}

export interface AdminTeamMember {
  uid: string;
  name: string;
  email: string | null;
  /** super: set outside the console (custom claim or the superAdmin flag). added: from this screen. */
  kind: "super" | "added";
  self: boolean;
  banned: boolean;
}
export interface AdminTeam {
  items: AdminTeamMember[];
  /** Whether the person asking may add and remove admins. */
  canManage: boolean;
}

/** A room (or flat) of a property the team registered. */
export interface FieldRoom {
  id: string;
  /** 0 = ground floor. */
  floor: number;
  number: string;
  /** "Room 101" / "Flat 3". */
  name: string;
  type: PropertyType;
  sharing: SharingOption;
  /** Per bed for a PG room, otherwise for the whole room or flat. */
  rent: number;
  deposit: number | null;
  /** Beds in it (1 for a private room or a flat). */
  beds: number;
  /** Beds offered now. Above 0, the room is online. */
  freeBeds: number;
  /** Its listing, once it has been online. */
  listing: { id: string; slug: string | null; status: ListingStatus; daysLeft: number | null; adminBlockReason: string | null } | null;
}

/** A property with floors and rooms that the team registered for an owner. */
export interface FieldBuildingRow {
  id: string;
  fieldOwnerId: string;
  ownerName: string;
  name: string;
  kind: "PG" | "FLATS";
  locality: string;
  city: string;
  coverUrl: string | null;
  rooms: number;
  beds: number;
  freeBeds: number;
  /** Rooms seekers can open now. */
  onlineRooms: number;
  /** Rooms with a free bed whose listing ran out (posted with an end date): "Repost" brings them back. */
  expiredRooms: number;
  verified: boolean;
  /** Now in the owner's own account: read-only for the team. */
  handedOver: boolean;
  createdAt: number;
}

export interface FieldBuildingDetail {
  building: FieldBuildingRow;
  owner: FieldOwnerRow;
  /** The shared details, as the form edits them (a room's type, size and rent are its own). */
  input: PropertyInput;
  floors: { floor: number; rooms: FieldRoom[] }[];
  /**
   * A live room's listing under the property's name, link and lowest rent: its page shows the whole
   * property, so its link and its To-Let board stand for all of it. Null while no room is online.
   */
  link: FieldListingRow | null;
}

export interface FieldDashboard {
  owners: FieldOwnerRow[];
  /** Listings that stand alone (a room of a property is counted under `buildings`). */
  listings: FieldListingRow[];
  buildings: FieldBuildingRow[];
}

export interface FieldOwnerDetail {
  owner: FieldOwnerRow;
  listings: FieldListingRow[];
  buildings: FieldBuildingRow[];
}

export interface FieldListingDetail {
  listing: FieldListingRow;
  owner: FieldOwnerRow;
  editable: EditableProperty;
}
