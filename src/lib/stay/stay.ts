/**
 * My Stay: what a tenant sees of the place they live in, once the owner's invite code linked their
 * account. A port of the app's `MyStay` (lib/domain/management_models.dart), `rent_pay_use_cases`
 * and the tenant's half of `complaint_use_cases`. The documents, the rules and the Worker are the
 * app's, so a stay linked on the phone shows here and the other way round.
 */
import type { Complaint } from "@/lib/manage/community";
import type { HouseInfo, RentMonth } from "@/lib/manage/extras";
import type { FoodPhotos } from "./food";
import { DAY_MS, type FoodMenuDoc, type Location, PENDING_MESSAGE, type Tenancy, dueFor, isActive, isPaid, unpaidMonths } from "@/lib/manage/models";


export interface MyStay {
  tenancy: Tenancy;
  placeName: string;
  /** The locality without its bracketed part: "Kondapur". */
  area: string;
  /** "Room 101 · Bed A", or "Flat 301". */
  spaceName: string;
  /** The floor of the tenant's room (0 = ground), to show that floor's Wi-Fi first; null when unknown. */
  floor: number | null;
  ownerName: string;
  ownerPhone: string | null;
  /** The owner's UPI ID; null hides Pay rent (the tenant pays the usual way). */
  upiId: string | null;
  /** UPI payments the tenant reported, by month key. */
  rentMonths: Record<string, RentMonth>;
  /** Listings of the place's rooms, which the tenant can rate; their own room's first. */
  listingIds: string[];
  /** The place's weekly menu (empty when it doesn't serve food). */
  foodMenu: FoodMenuDoc;
  servesFood: boolean;
  /** Photos of the food by day ("20261212"), newest days only. */
  foodPhotos: FoodPhotos;
  /** The place has a caretaker, so the tenant can complain about them (to the owner only). */
  hasCaretaker: boolean;
  /** uid → name, to say who marked rent paid or not paid. */
  caretakers: Record<string, string>;
  house: HouseInfo;
  location: Location | null;
}

/** The owner recorded the move-out. */
export const stayEnded = (s: Pick<MyStay, "tenancy">) => !isActive(s.tenancy);

/** A month's rent as the tenant sees it. */
export type TenantRent = "due" | "sent" | "notReceived" | "paid";

/**
 * The owner confirmed the tenant's UPI payment for `month`, then took it back (Undo). The report
 * stays PAID (the rules only let a SENT one change) and the Worker refuses another "I've paid" for
 * that month, so it has to be settled with the owner directly.
 */
export const reopenedByOwner = (s: Pick<MyStay, "tenancy" | "rentMonths">, month: string) => !isPaid(s.tenancy, month) && s.rentMonths[month]?.status === "PAID";

/** Paid comes from the owner's records; otherwise what happened to the tenant's UPI payment. */
export function rentStateOf(s: Pick<MyStay, "tenancy" | "rentMonths">, month: string): TenantRent {
  if (isPaid(s.tenancy, month)) return "paid";
  const status = s.rentMonths[month]?.status;
  return status === "SENT" ? "sent" : status === "NOT_RECEIVED" ? "notReceived" : "due";
}

/** Months still to pay: not paid and not waiting for the owner's answer, newest first. */
const toPay = (s: Pick<MyStay, "tenancy" | "rentMonths">, now: number) => unpaidMonths(s.tenancy, now).filter((m) => rentStateOf(s, m) !== "sent");

/** The month to pay next: the oldest one not paid and not waiting for the owner. */
export function nextToPay(s: Pick<MyStay, "tenancy" | "rentMonths">, now: number): string | null {
  // unpaidMonths is newest first, so the oldest is the last.
  return toPay(s, now).at(-1) ?? null;
}

/** How many months are still to pay. */
export const unpaidCount = (s: Pick<MyStay, "tenancy" | "rentMonths">, now: number) => toPay(s, now).length;

/** What the tenant owes across every month not paid and not waiting for the owner's answer. */
export function totalDue(s: Pick<MyStay, "tenancy" | "rentMonths">, now: number): number {
  return toPay(s, now).reduce((sum, m) => sum + dueFor(s.tenancy, m), 0);
}

export const RENT_STATE_LABEL: Record<TenantRent, string> = { due: "Due", sent: "Waiting for owner", notReceived: "Not received", paid: "Paid" };

// ───────────── Pay rent by UPI ─────────────

/** The 12-digit UPI transaction reference. */
export const UTR_PATTERN = /^\d{12}$/;

/**
 * upi://pay link that opens the phone's UPI app (GPay, PhonePe, Paytm…) with everything filled in.
 * The UPI ID stays unencoded (some apps refuse %40); it only holds [A-Za-z0-9._-@].
 */
export function upiPayUri({ upiId, payee, amount, note }: { upiId: string; payee: string; amount: number; note: string }): string {
  return `upi://pay?pa=${upiId}&pn=${encodeURIComponent(payee)}&am=${Math.trunc(amount)}.00&cu=INR&tn=${encodeURIComponent(note)}`;
}

/** The link Pay rent opens for `month`, as the app builds it. */
export const payRentUri = (s: MyStay, month: string) =>
  upiPayUri({ upiId: s.upiId ?? "", payee: s.ownerName || s.placeName, amount: dueFor(s.tenancy, month), note: `EasyStay ${s.tenancy.id} ${month}` });

// ───────────── Complaints, from the tenant's side ─────────────

export const MAX_COMPLAINT_PHOTOS = 3;
/** Days after "Resolved" in which the tenant can reopen a complaint. */
export const REOPEN_DAYS = 7;
export const canReopen = (c: Pick<Complaint, "status" | "resolvedAt">, now: number) => c.status === "RESOLVED" && c.resolvedAt !== null && now <= c.resolvedAt + REOPEN_DAYS * DAY_MS;

// ───────────── What the Worker says ─────────────

export type StayErrorKind =
  | "inviteInvalid"
  | "inviteExpired"
  | "inviteUsed"
  | "alreadyInStay"
  | "caretakerHere"
  | "isCaretaker"
  | "tooManyTries"
  | "busy"
  | "utrUsed"
  | "rentAlreadySent"
  | "invalidUtr"
  | "invalidProof"
  | "invalidMoveOutDate"
  | "noticeConfirmed"
  | "notFound"
  | "loginRequired"
  | "invalid"
  | "network"
  | "pending";

/** Why a caretaker (of any place, also one paused for now) can't link a stay as a tenant. */
export const IS_CARETAKER = "You look after a place for its owner as a caretaker, so you can’t also join a stay as a tenant. Ask the owner who added you to remove you first.";

const MESSAGES: Record<StayErrorKind, string> = {
  inviteInvalid: "That code doesn't match any invite. Check it with your owner.",
  inviteExpired: "This code has expired. Ask your owner for a new one.",
  inviteUsed: "This code was already used. Ask your owner for a new one.",
  alreadyInStay: "You're already linked to a stay. Ask that owner to record your move-out first.",
  caretakerHere: "You look after this place for its owner, so you can't also be linked as its tenant.",
  isCaretaker: IS_CARETAKER,
  tooManyTries: "Too many tries. Wait an hour, then check the code with your owner.",
  busy: "Couldn’t finish just now. Please try again.",
  utrUsed: "This UTR was already used. Check the number in your UPI app.",
  rentAlreadySent: "This month is already paid, or waiting for your owner's answer.",
  invalidUtr: "Enter the 12-digit UTR from your UPI app, or attach a screenshot of the payment.",
  invalidProof: "The screenshot didn't upload properly. Attach it again.",
  invalidMoveOutDate: "Choose a move-out date from tomorrow up to 90 days ahead.",
  noticeConfirmed: "Your owner already confirmed this date. Talk to your owner to change it.",
  notFound: "This stay is no longer linked to your account.",
  loginRequired: "Please sign in again.",
  invalid: "Check the details and try again.",
  network: "Couldn't reach EasyStay. Check your connection and try again.",
  // A write Firestore still holds in this tab: it goes out when the connection is back.
  pending: PENDING_MESSAGE,
};

export class StayError extends Error {
  constructor(
    public readonly kind: StayErrorKind,
    message?: string,
  ) {
    super(message ?? MESSAGES[kind]);
    this.name = "StayError";
  }
}

/** The change is kept on this device and goes out when the connection is back: a notice to show, not a failure. */
export const stayPending = (e: unknown): e is StayError => e instanceof StayError && e.kind === "pending";

/** The Worker's error code as something to tell the tenant (same table as the app's stay repository). */
export function stayErrorFor(code: string): StayError {
  const kinds: Record<string, StayErrorKind> = {
    invalid_code: "inviteInvalid",
    bad_id: "inviteInvalid",
    expired: "inviteExpired",
    used: "inviteUsed",
    already_linked: "alreadyInStay",
    caretaker_here: "caretakerHere",
    is_caretaker: "isCaretaker",
    too_many_tries: "tooManyTries",
    // The place kept changing while linking (invite_redeem retries 3 times): nothing was saved.
    busy: "busy",
    utr_used: "utrUsed",
    already_sent: "rentAlreadySent",
    paid: "rentAlreadySent",
    bad_utr: "invalidUtr",
    bad_proof: "invalidProof",
    bad_date: "invalidMoveOutDate",
    confirmed: "noticeConfirmed",
    ended: "notFound",
    not_your_stay: "notFound",
    missing_token: "loginRequired",
    bad_month: "invalid",
  };
  return new StayError(kinds[code] ?? "network");
}

/** What the invite code leads to, shown before the tenant links their account. */
export interface StayPreview {
  code: string;
  placeName: string;
  area: string;
  spaceName: string;
  rent: number;
  deposit: number;
  joinedAt: number;
  ownerName: string;
}

/** A row of the tenant's notification list (users/{uid}/inbox, written by the Worker). */
export interface InboxNotice {
  id: string;
  kind: string;
  title: string;
  body: string;
  at: number;
  read: boolean;
  propertyId: string | null;
}

const TENANT_COMPLAINT_TITLES = new Set(["Owner replied", "Complaint resolved", "Complaint in progress"]);

/**
 * Where a notification leads on the web, or null when there is nothing to open. `manager`: the
 * person has the Manage dashboard (an owner, or a caretaker of some place). Complaint notices go
 * to both sides under one kind, so their title tells which side this one is for.
 */
export function inboxHref(n: Pick<InboxNotice, "kind" | "title" | "propertyId">, manager: boolean): string | null {
  const listing = n.propertyId ? `/properties/${n.propertyId}` : null;
  switch (n.kind) {
    case "rent_due":
    case "rent_confirmed":
    case "rent_not_received":
      return "/my-stay/rent";
    case "notice":
      return "/my-stay";
    // Sent to both sides under one kind: the tenant's says their stay has ended.
    case "move_out":
      return n.title === "Your stay has ended" || !manager ? "/my-stay" : "/manage/tenants";
    case "complaint":
      // Anything else ("New complaint", "Tenant replied"…) went to the owner or a caretaker.
      return TENANT_COMPLAINT_TITLES.has(n.title) ? "/my-stay#complaints" : "/manage/complaints";
    case "rent":
    case "rent_sent":
      return "/manage/rent";
    case "tenant_linked":
    case "tenant_notice":
      return "/manage/tenants";
    case "away":
      return "/manage/away";
    case "maintenance":
      return "/manage/inventory";
    case "plan":
    case "plan_request":
      return manager ? "/manage/plans" : null;
    case "approved":
      return "/manage";
    case "rejected":
      return "/owner/setup";
    case "expired":
    case "reminder":
    case "weekly":
    case "blocked":
    case "unblocked":
      return "/manage/listings";
    case "enquiry":
    case "rating":
      return n.propertyId ? `/manage/listings/${n.propertyId}/stats` : "/manage/listings";
    case "visit":
      return manager ? "/manage/visits" : listing;
    case "alert_summary":
      return listing ?? "/properties";
    default:
      // New-place alerts, waitlist and saved-place changes carry the listing.
      return listing;
  }
}
