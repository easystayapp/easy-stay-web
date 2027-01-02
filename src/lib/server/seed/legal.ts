/**
 * The legal pages, word for word from the app's drafts in
 * `easystay_flutter/project_guide/website/` (terms-and-conditions.html,
 * privacy-policy.html, delete-account.html). They live in code, not in the CMS,
 * so the website always says what the app links to (spec §9 Phase 0 item 2.1).
 * Change them here, together with the app's copy.
 *
 * Every blank in the drafts is a value in LEGAL. Until EasyStay fills one in it
 * keeps its `[PLACEHOLDER]` here, the pages leave it out, and `missingLegalValues()` lists it.
 * The drafts are not legal advice: have them checked before publishing.
 */
import { SUPPORT_EMAIL } from "@/lib/support";
import type { Page, PageSection } from "@/lib/domain/content";

export const LEGAL = {
  supportEmail: SUPPORT_EMAIL,
  supportPhone: "[SUPPORT PHONE]",
  legalName: "[LEGAL NAME OF THE BUSINESS]",
  address: "[ADDRESS]",
  /** Courts with jurisdiction (terms §13). */
  city: "[CITY]",
  grievanceOfficer: "[GRIEVANCE OFFICER NAME]",
  effectiveDate: "[DATE]",
  /** Days to reply to an emailed deletion request (delete-account page). */
  deletionReplyDays: "[NUMBER]",
  /** Days to reply to a data request (privacy §5). */
  privacyReplyDays: "[NUMBER]",
  /** Terms §5, e.g. "GST". */
  taxNote: "[GST / taxes as applicable]",
  /** Terms §5: what the struck-through price is. */
  standardPriceNote: "[standard price, offered from DATE]",
  /** Terms §5: how owners pay EasyStay. */
  paymentMethod: "[UPI / bank transfer]",
  /** Terms §5. */
  refundPolicy:
    "[REFUND POLICY, for example: no refunds for a month that has started; write to us within 7 days if you were charged by mistake.]",
};

/** LEGAL keys still holding their [PLACEHOLDER]. Empty when the pages are ready to publish. */
export function missingLegalValues(): (keyof typeof LEGAL)[] {
  return (Object.keys(LEGAL) as (keyof typeof LEGAL)[]).filter((k) => /^\[.*\]$/.test(LEGAL[k]));
}

export type LegalKey = keyof typeof LEGAL;
export const LEGAL_KEYS = Object.keys(LEGAL) as LegalKey[];
const isBlank = (v: string) => /^\[.*\]$/.test(v);

/** What each blank is, for the team filling it in from the admin console. */
export const LEGAL_LABELS: Record<LegalKey, string> = {
  supportEmail: "Support email",
  supportPhone: "Support phone",
  legalName: "Legal name of the business",
  address: "Registered address",
  city: "City whose courts have jurisdiction",
  grievanceOfficer: "Grievance officer’s name",
  effectiveDate: "Effective date of the terms and policy",
  deletionReplyDays: "Days to reply to a deletion request",
  privacyReplyDays: "Days to reply to a data request",
  taxNote: "Tax note on prices (for example GST)",
  standardPriceNote: "What the struck-through price is",
  paymentMethod: "How owners pay EasyStay",
  refundPolicy: "Refund policy",
};

const section = (heading: string | null, paragraphs: string[] = [], items: string[] = []): PageSection => ({
  anchor: null,
  heading,
  paragraphs,
  items,
});

/**
 * The pages, with their blanks filled from what the team saved (Admin › Site pages); a value written
 * into LEGAL above always wins. Words that need a value nobody has given yet are left out, so visitors
 * never read a [PLACEHOLDER]; `given(key, words)` marks them. The admin console still lists what is missing.
 */
function pagesWith(saved: Record<string, string>): Page[] {
  const L = Object.fromEntries(LEGAL_KEYS.map((k) => [k, isBlank(LEGAL[k]) ? saved[k]?.trim() || "" : LEGAL[k]])) as Record<LegalKey, string>;
  const given = (key: LegalKey, words: string, otherwise = "") => (L[key] ? words : otherwise);
  return [
  {
    slug: "terms",
    title: `Terms and Conditions`,
    intro: `${given("effectiveDate", `Effective date: ${L.effectiveDate}. `)}These terms apply to the EasyStay mobile app and the website easystay.in (together "EasyStay"${given("legalName", "", given("address", "", ', or "we"'))})${given("legalName", `, operated by ${L.legalName}`)}${given("address", `, ${L.address}`)}${given("legalName", ' ("we")', given("address", ' ("we")'))}. By using EasyStay you agree to them, and to our Privacy Policy.`,
    sections: [
      section(
        `1. What EasyStay does`,
        [
          `EasyStay lets people find PGs, hostels, rooms and flats and contact the owners directly. It also gives owners tools to manage their properties, tenants and rent records. We are not a broker, landlord or party to any rental agreement, and we do not collect rent or deposits.`,
        ],
        [],
      ),
      section(
        `2. Your account`,
        [
          `You can browse without an account. Contacting owners, rating and listing need a Google or Apple sign-in. You must be at least 18 years old to sign in, and you are responsible for activity on your account.`,
        ],
        [],
      ),
      section(
        `3. Owners and listings`,
        [],
        [
          `We review owner accounts before they can list, and may refuse or withdraw approval.`,
          `List only places you own or are authorised to rent out, with correct rent, photos and availability.`,
          `A listing is shown until you take it off. Remove or update it when the place is taken.`,
          `We may hide or block a listing that seems false, unsafe or against these terms, and will tell you why.`,
          `Your contact number is shown to signed-in users who want to contact you.`,
          `Do not post false, misleading, discriminatory or unlawful content.`,
        ],
      ),
      section(
        `4. Tenant information`,
        [
          `Owners who record tenant details in the app are responsible for having the right to do so, for keeping them correct, and for following applicable law.`,
          `**Rent by UPI.** "Pay rent" opens your own UPI app to pay the owner directly. EasyStay never receives, holds or transfers rent or deposits, is not a payment service, and is not responsible for payments, failed or wrong transfers, refunds or disputes between tenants and owners. A payment counts as received only when the owner confirms it; a "success" screen in a payment app is not proof for EasyStay. Report only real payments with their correct UTR.`,
          `**Complaints.** Tenants can raise complaints about their stay and owners can reply. Keep them honest, relevant and respectful; the content rules in section 3 apply. Photos must show only the problem, not people. The owner is responsible for acting on complaints; EasyStay only passes them on.`,
          `**Giving notice.** A linked tenant can tell the owner their move-out date in the app. This is a message to the owner, not a legal notice under your rental agreement; the notice period and terms in your agreement still apply. The owner confirms the date; on a confirmed date the stay ends in EasyStay and the space may be listed again. Owners must record or confirm only dates agreed with the tenant.`,
          `**Rent agreement template.** The rent agreement PDF is a plain template filled in from your records. It is not legal advice, is not stamped or registered, and may not meet the rules of your state. You are responsible for its terms, for stamp duty and registration where required, and for checking it before you and the tenant sign.`,
          `**Tenant documents.** Add a tenant's documents only with the tenant's agreement and only what you need for the tenancy. For Aadhaar, EasyStay keeps only the last 4 digits. You are responsible for how you use these documents.`,
          `**Featured listings.** With premium, you can feature one live listing at a time for 7 days. It is shown first in search results with a "Featured" tag. Featuring does not change ratings or verify a listing, and EasyStay may remove it from a listing that breaks these terms.`,
          `**Move-in and move-out photos.** Photos must show the room and its contents only, not people. EasyStay records the date it received each photo; that date is not proof of when it was taken. Deposit disputes are between the owner and the tenant.`,
          `**Ratings by tenants.** Tenants linked to a stay can rate that place. Ratings from tenants who stayed a month or more with rent paid show "Verified tenant" and count double in the average. Rate honestly and only from your own experience.`,
          `**Visits.** A visit booking is an appointment between you and the owner, not a reservation of the place. Owners should keep the visiting hours they offer and answer requests; seekers should cancel if they can't come. EasyStay only passes the messages on.`,
          `**Waitlist.** When an owner keeps a full place visible, seekers can join its waitlist and are told when a bed is free. Joining doesn't reserve a bed or oblige the owner to rent to you; the first to agree with the owner gets it.`,
          `**Caretakers.** An owner can add caretakers to a property by email. A caretaker can manage that property for the owner (rooms, listings, tenants, rent, reminders, complaints, notices and the food menu) but can't add or delete properties, change the UPI ID or add caretakers. The owner is responsible for what their caretakers do, and can remove one at any time. Each change shows who made it.`,
          `An owner can invite a tenant to link their EasyStay account with a code. Linking is the tenant's choice. A linked tenant sees their own stay as the owner recorded it; the owner remains responsible for those records. Send an invite code only to that tenant.`,
        ],
        [],
      ),
      section(
        `5. Premium plans`,
        [
          `**Free premium.** When we verify you as an owner you get every premium feature, including caretakers, free for 6 months. For owners verified before 1 January 2027 the 6 months start on 1 January 2027. The app shows the end date and reminds you 30, 7 and 1 days before it.`,
          `**Plans and prices.** After the free period you keep the Free plan at no cost. Premium costs ₹499 per month and Multi-user (Premium plus caretakers) ₹999 per month${given("taxNote", `, including ${L.taxNote}`)}. ${given("standardPriceNote", `The higher price shown next to each (₹1999 and ₹3999) is the plan's ${L.standardPriceNote}, and the discount shown is worked out from the two prices.`, "The discount shown is worked out from the higher price shown next to each (₹1999 and ₹3999).")}`,
          `**How to pay.** Ask for a plan in the app (Plans). We call you on your registered number, you pay us${given("paymentMethod", ` by ${L.paymentMethod}`)}, and we activate the plan for the months you paid. We record the amount, the payment reference and the date. Plans do not renew automatically; we remind you 3 days before a plan ends.`,
          `**When a plan or the free period ends.** Free features keep working and nothing is deleted. Premium features are locked until a plan is active again, and caretakers can't manage your places until Multi-user is active.`,
          `${given("refundPolicy", `**Refunds.** ${L.refundPolicy}`, "**Price changes.**")} We may change prices for the future with notice in the app; a plan you have paid for keeps its price until it ends.`,
        ],
        [],
      ),
      section(
        `6. Seekers`,
        [
          `Visit and check a place and its owner before paying anything. Use contact details only to enquire about the listing.`,
        ],
        [],
      ),
      section(
        `7. Ratings`,
        [
          `Only people who contacted an owner through EasyStay can rate. Ratings must be honest and based on your own experience. We may remove ratings that are abusive or false.`,
        ],
        [],
      ),
      section(
        `8. Content`,
        [
          `You keep ownership of what you post and allow us to store and show it in EasyStay for as long as it is posted.`,
        ],
        [],
      ),
      section(
        `9. Suspension`,
        [
          `We may remove content or suspend accounts that break these terms or the law.`,
        ],
        [],
      ),
      section(
        `10. Liability`,
        [
          `Listings and ratings are provided by users. Reviewing an owner's account does not mean we have checked each listing. To the extent the law allows, EasyStay is provided "as is" and we are not liable for dealings between users.`,
        ],
        [],
      ),
      section(
        `11. Notifications`,
        [
          `We send notifications about your listings, enquiries, ratings, rent and account, and, if you choose, about places you saved and new places. You can turn them off in the app or in your phone's settings.`,
        ],
        [],
      ),
      section(
        `12. Ending your use`,
        [
          `You can delete your account in the app: Menu → Account settings → Delete my account. See easystay.in/delete-account for other ways.`,
        ],
        [],
      ),
      section(
        `13. Changes and law`,
        [
          `We may update these terms${given("effectiveDate", " and will change the date above")}. These terms are governed by the laws of India${given("city", `, with courts at ${L.city} having jurisdiction`)}.`,
        ],
        [],
      ),
      section(
        `14. Contact`,
        [
          `${L.supportEmail}${given("supportPhone", ` · ${L.supportPhone}`)}`,
        ],
        [],
      ),
    ],
  },
  {
    slug: "privacy",
    title: `Privacy Policy`,
    intro: `${given("effectiveDate", `Effective date: ${L.effectiveDate}. `)}This policy explains what the EasyStay app and the website easystay.in (together "EasyStay")${given("legalName", `, operated by ${L.legalName}`)}${given("address", `, ${L.address}`)}${given("legalName", ",", given("address", ","))} collect and why. The app and the website share one account and one database.`,
    sections: [
      section(
        `1. What we collect`,
        [],
        [
          `**Name, email and profile photo link from Google, or name and email from Apple (which may be an Apple private relay address).** When you sign in. Why: your account.`,
          `**Name, mobile number and property address.** When you ask to list property. Why: to verify you. We may call you and ask for proof of ownership on WhatsApp. If we can't verify you, we record the reason and show it to you.`,
          `**Contact and WhatsApp number.** When you are an owner. Why: so seekers can reach you.`,
          `**Listing details, address and photos.** When you list or manage a property. Why: to show your listings.`,
          `**Floors, rooms, tenant name, mobile number, rent, deposit, dates and rent status, rent reminder pauses (reason and date) and electricity meter readings (with an optional photo of the meter, which the tenants sharing that bill also see) with each tenant's share; expenses of a property (category, amount, date, note, who added it); staff (name, role, mobile number, salary, payments and advances); inventory and service dates; notices posted on the notice board.** When an owner or their caretaker types them. Why: the owner's private records, and the owner's profit (rent collected minus expenses).`,
          `**Caretaker invites: the email the owner types, and the caretaker's name once they accept; who marked each change (for example "Marked paid by Ravi (caretaker)").** When an owner adds a caretaker to a property, and when the owner or a caretaker changes a tenant's record. Why: so the invited person can accept with that email and manage the property for the owner, and the owner sees what a caretaker did. The owner can remove a caretaker at any time; their access ends at once.`,
          `**Plan details: when your free premium ends, your plan and its end date, plan requests (plan asked for, your name and number) and payments you made to us (amount, payment reference, date).** When we verify you as an owner, when you ask for a plan, and when we activate one after you paid. Why: to unlock the features you paid for, remind you before your free period or plan ends, call you about a request, and keep accounts. Plan requests are removed once handled or when you withdraw them.`,
          `**Reports about listings: the listing, your reason and note.** When you tap "Report this listing". Why: so EasyStay can check the listing and block it if needed. Seen only by EasyStay, never by the owner. Deleting your account removes your reports.`,
          `**Owner's UPI ID.** When an owner adds it to a property. Why: so linked tenants can pay rent from their UPI app. Shown only to that property's linked tenants, never on the listing.`,
          `**UPI payment reference (UTR) and/or a screenshot of the payment, month and amount.** When a tenant reports a rent payment with "I've paid". Why: so the owner can find the payment in their UPI app or bank and confirm it. Seen by the tenant, the owner and the property's caretakers. The screenshot is stored at a random, unguessable link that EasyStay shows only to them. We check that a UTR is used only once.`,
          `**Rent history: each time a month is marked paid or not paid, who did it and when.** When an owner or their caretaker marks a month paid, or undoes it. Why: a record both sides can rely on if there is a disagreement. Seen by the owner, the property's caretakers and the linked tenant. It can't be edited or removed in the app.`,
          `**Away days (from, to and an optional note) and meals a tenant skips.** When a linked tenant says they're away or switches off a meal in My Stay. Why: so the owner and the property's caretakers know who is away and how many meals to cook. Seen only by that tenant, the owner and the property's caretakers. Removed 30 days after the day or period ends.`,
          `**House info of a property: Wi-Fi name and password, when the gate closes, house rules and important phone numbers (for example a warden).** When an owner or their caretaker types them. Why: so the tenants living there have them in My Stay. Seen only by the owner, the property's caretakers and tenants who live there now, not former tenants or the public.`,
          `**Complaints: category, description, up to 3 photos and replies.** When a linked tenant raises a complaint or either side replies. Why: so the owner can fix the problem. Seen only by the tenant who raised it, the owner and the property's caretakers; a complaint about the caretaker is seen only by the tenant and the owner. Kept with the owner's records of the property.`,
          `**Move-out date ("Give notice").** When a linked tenant gives notice, or the owner records a move-out date. Why: so the owner can confirm it and list the space again. On that date the stay ends and the space becomes free. Seen by the tenant and the owner.`,
          `**Waitlist: your name and the date you joined.** When you join the waitlist of a full place. Why: so we can tell you when a bed is free there. The owner of that place sees your name. Removed after 60 days, when you leave the waitlist, or when the owner removes you.`,
          `**Move-in and move-out photos of the room, with the date EasyStay received them.** When the owner or a linked tenant adds them. Why: a record of the room's condition, used when settling the deposit. Seen by the owner and the linked tenant. Each person can remove only their own; deleting your account removes the photos you added.`,
          `**Tenant documents: type (ID proof, agreement, photo, other), the kind of ID and, for Aadhaar, only its last 4 digits (never a copy), photos of other documents, a short note, who added it and when.** When an owner or their caretaker adds them to a tenant's record, after confirming that the tenant agreed. Why: the owner's record of the tenancy. Files are kept privately and opened only by that owner and the property's caretakers, never shown publicly. The owner can delete them at any time; deleting the owner's account deletes them.`,
          `**Visit bookings: your name, the place, day and time, your note and (if you add it) your mobile number.** When you book a visit. Why: so the owner can confirm, suggest another time or call you. Seen by you and that owner. Booking counts as contacting the owner, so you can rate the place.`,
          `**The link between your account and your stay.** When you enter your owner's invite code in My Stay and accept. Why: so you can see your room, rent and payment status, and your owner sees that you use EasyStay.`,
          `**Saved places, places you contacted, ratings you write.** When you use these features. Why: to provide them; only people who contacted an owner can rate.`,
          `**Location.** Only when you use "my location", with your permission. Why: to place a property on the map, show places near you and how far they are. It is not stored on our servers, except as below.`,
          `**New place alert settings: city, up to 3 localities or a location with a distance ("Near me"), type, budget, for whom, sharing or BHK, how often.** When you turn on new place alerts. Why: to tell you about new places that match. A "Near me" location is saved once, when you set it, and is not followed as you move. You can change it or turn alerts off at any time; deleting your account removes it.`,
          `**Notification token of your phone.** When you are signed in. Why: to send you notifications.`,
          `**Notifications sent to you (title, text, time, whether you read them).** When we notify you about an enquiry, rating, rent, listing or your account. Why: so you can see them in the app even if the phone notification was missed. Kept for 60 days.`,
          `**Number of times a listing was opened.** When a listing is viewed. Why: owner statistics. We do not store who viewed it.`,
        ],
      ),
      section(
        null,
        [
          `Alerts about places you saved and new places in your city are kept only on your phone.`,
        ],
        [],
      ),
      section(
        `2. Who can see it`,
        [
          `We do not sell personal information and do not show advertising.`,
        ],
        [
          `**Everyone:** listing details and photos, ratings with the writer's first name. If you rate a place where your stay is linked on EasyStay and you stayed a month or more with rent paid, your rating shows "Verified tenant".`,
          `**Signed-in users:** an owner's contact numbers for a listing.`,
          `**Only the owner, and the caretakers the owner adds to a property:** buildings, rooms, tenants and rent records, expenses, tenant documents, complaints, move-out dates and room photos. A caretaker sees only the properties they were added to, and never a complaint about caretakers.`,
          `**Only the owner:** visit requests and the names of people on their places' waitlists.`,
          `**A tenant who linked their account with the owner's invite code:** their own tenancy (rent, deposit with any deductions and the amount returned, dates, payment status and rent history), their room and the building, the building's house info while they live there, and the owner's name and contact number. Never other tenants' details.`,
          `**Only you:** your email, saved and contacted places, notifications, settings.`,
          `**EasyStay staff:** owner verification details, and other data only when needed to run EasyStay, answer you or meet a legal duty.`,
        ],
      ),
      section(
        `3. Services we use`,
        [
          `Google Firebase (sign-in, database, notifications), Apple (Sign in with Apple), Google Maps and Places (maps and address search) and Cloudflare (photo storage and the server that sends notifications and lists places by city) process data for us. Their servers may be outside India. Calls and WhatsApp messages take place in those apps, under their own policies.`,
        ],
        [],
      ),
      section(
        `4. How long we keep it`,
        [
          `Until you delete it or your account. Notifications are removed after 60 days. Deleting your account removes your profile, the link to your stay (your owner keeps their own record of your tenancy), your waitlist entries and visit bookings, notifications, EasyStay's access to your Apple sign-in, listings, photos, properties, tenant and rent records and tenant documents. Ratings you wrote stay without your name. Copies in backups are removed over time.`,
        ],
        [],
      ),
      section(
        `5. Your choices and rights`,
        [
          `You can ask us for a summary of the personal data we hold about you, and ask us to correct, complete or erase it, by writing to the contact below.${given("privacyReplyDays", ` We reply within ${L.privacyReplyDays} days.`)} If an owner has recorded you as a tenant, ask that owner or contact us to see, correct or remove your details.`,
        ],
        [
          `Change your name: Menu → Account settings.`,
          `Change numbers, contact method and reminders: Menu → Owner settings.`,
          `Choose what you are notified about: Notifications → settings.`,
          `Turn off location or notifications in your phone's settings.`,
          `Delete everything: Menu → Account settings → Delete my account, or see easystay.in/delete-account.`,
        ],
      ),
      section(
        `6. Security`,
        [
          `Data is sent over encrypted connections and protected by access rules. No system is completely secure. If a breach affects your data, we will tell you and the authorities as the law requires.`,
        ],
        [],
      ),
      section(
        `7. Children`,
        [
          `EasyStay is not meant for people under 18.`,
        ],
        [],
      ),
      section(
        `8. Changes and contact`,
        [
          `We will post updates here${given("effectiveDate", " and change the date above")}. Questions, requests and grievances: ${given("grievanceOfficer", `${L.grievanceOfficer}, `)}${L.supportEmail}${given("address", `, ${L.address}`)}.`,
        ],
        [],
      ),
    ],
  },
  {
    slug: "delete-account",
    title: `Delete your EasyStay account`,
    intro: `Uninstalling the app does not delete your account. Use one of these ways.`,
    sections: [
      section(
        `In the app`,
        [],
        [
          `Open EasyStay and tap the menu button.`,
          `Tap **Account settings**.`,
          `Tap **Delete my account** and confirm with the Google or Apple account you signed in with.`,
        ],
      ),
      // After the steps, as in the app's draft (pages show paragraphs before list items).
      section(null, [`Your account is deleted at once.`], []),
      section(
        `Without the app`,
        [
          `Email ${L.supportEmail} from the address you sign in with and ask us to delete your EasyStay account. We will delete it and reply${given("deletionReplyDays", ` within ${L.deletionReplyDays} days`, " to you")}.`,
        ],
        [],
      ),
      section(
        `What is deleted`,
        [
          `Your profile, EasyStay's access to your Apple sign-in, contact numbers, saved and contacted places, waitlist entries, visit bookings, notifications, listings, photos, buildings, rooms, tenant details and rent records.`,
        ],
        [],
      ),
      section(
        `What is kept`,
        [
          `Ratings you wrote stay with the property, without your name. Copies in backups are removed over time.`,
        ],
        [],
      ),
    ],
  },
  ];
}

export const LEGAL_PAGES = pagesWith({});

/** A legal page with the saved values in it. */
export const fillLegal = (page: Page, values: Record<string, string>): Page => pagesWith(values).find((p) => p.slug === page.slug) ?? page;

export const LEGAL_SLUGS = LEGAL_PAGES.map((p) => p.slug);
