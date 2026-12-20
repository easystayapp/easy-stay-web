import { describe, expect, test } from "vitest";
import type { RentMonth, RentStatus } from "@/lib/manage/extras";
import { DAY_MS, EMPTY_DEPOSIT, type Tenancy } from "@/lib/manage/models";
import { FOOD_PHOTO_DAYS, type FoodPhotos, foodDayKey, foodDayStart, foodPhotosFromFirestore, foodPhotosToFirestore, recentFoodDays, withFoodPhoto } from "./food";
import { type MyStay, StayError, UTR_PATTERN, canReopen, inboxHref, nextToPay, payRentUri, rentStateOf, stayEnded, stayErrorFor, totalDue, upiPayUri } from "./stay";

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 12, 12, 10);

const tenancy = (over: Partial<Tenancy> = {}): Tenancy => ({
  id: "t1",
  ownerId: "o1",
  buildingId: "b1",
  unitId: "u1",
  bed: "A",
  name: "Asha",
  phone: "+91 98765 43210",
  rent: 8000,
  deposit: 5000,
  joinedAt: at(2026, 10, 3),
  createdAt: at(2026, 10, 3),
  leftAt: null,
  payments: {},
  linkedUid: "tenant1",
  dueDay: 5,
  reminderPause: null,
  notice: null,
  paidOn: {},
  paidBy: {},
  updatedBy: "o1",
  depositRecord: EMPTY_DEPOSIT,
  endReason: null,
  moveInPhotos: [],
  moveOutPhotos: [],
  electricity: {},
  rentLog: [],
  payNotes: {},
  ...over,
});

const reported = (month: string, status: RentStatus): RentMonth => ({
  id: `t1_${month}`,
  tenancyId: "t1",
  buildingId: "b1",
  ownerId: "o1",
  tenantUid: "tenant1",
  month,
  amount: 8000,
  status,
  utr: "123456789012",
  proof: null,
  sentAt: NOW - DAY_MS,
  markedAt: null,
});

const stay = (t: Partial<Tenancy> = {}, months: RentMonth[] = [], over: Partial<MyStay> = {}): MyStay => ({
  tenancy: tenancy(t),
  placeName: "Sunrise PG",
  area: "Kondapur",
  spaceName: "Room 101 · Bed A",
  floor: 1,
  ownerName: "Ravi Kumar",
  ownerPhone: "+919876500000",
  upiId: "ravi.kumar@okhdfc",
  rentMonths: Object.fromEntries(months.map((m) => [m.month, m])),
  listingIds: [],
  foodMenu: {},
  servesFood: false,
  foodPhotos: {},
  hasCaretaker: false,
  caretakers: {},
  house: { wifis: [], gateTime: "", rules: "", contacts: [] },
  location: null,
  ...over,
});

describe("a month's rent as the tenant sees it", () => {
  test("the owner's record decides Paid, whatever the tenant reported", () => {
    const s = stay({ payments: { "202610": 8000 } }, [reported("202610", "NOT_RECEIVED"), reported("202611", "SENT"), reported("202612", "NOT_RECEIVED")]);
    expect(rentStateOf(s, "202610")).toBe("paid");
    expect(rentStateOf(s, "202611")).toBe("sent");
    expect(rentStateOf(s, "202612")).toBe("notReceived");
  });

  test("nothing reported is Due; so is a month the owner undid after confirming", () => {
    expect(rentStateOf(stay(), "202612")).toBe("due");
    expect(rentStateOf(stay({}, [reported("202612", "PAID")]), "202612")).toBe("due");
  });

  test("the month to pay next is the oldest one not paid and not waiting for the owner", () => {
    expect(nextToPay(stay(), NOW)).toBe("202610");
    expect(nextToPay(stay({ payments: { "202610": 8000 } }, [reported("202611", "SENT")]), NOW)).toBe("202612");
    expect(nextToPay(stay({ payments: { "202610": 8000 } }, [reported("202611", "NOT_RECEIVED")]), NOW)).toBe("202611");
    expect(nextToPay(stay({ payments: { "202610": 8000, "202611": 8000, "202612": 8000 } }), NOW)).toBeNull();
  });

  test("what is due adds the electricity share and leaves out months waiting for the owner", () => {
    const s = stay({ payments: { "202610": 8000 }, electricity: { "202612": 450 } }, [reported("202611", "SENT")]);
    expect(totalDue(s, NOW)).toBe(8450);
    expect(totalDue(stay(), NOW)).toBe(24000);
  });

  test("a stay the owner closed owes nothing here and has nothing to pay next", () => {
    const s = stay({ leftAt: at(2026, 11, 30) });
    expect(stayEnded(s)).toBe(true);
    expect(nextToPay(s, NOW)).toBeNull();
    expect(totalDue(s, NOW)).toBe(0);
  });
});

describe("Pay rent by UPI", () => {
  test("the link fills in the UPI ID, the owner's name, the amount and a note naming the month", () => {
    expect(upiPayUri({ upiId: "ravi.kumar@okhdfc", payee: "Ravi Kumar", amount: 8450, note: "EasyStay t1 202612" })).toBe("upi://pay?pa=ravi.kumar@okhdfc&pn=Ravi%20Kumar&am=8450.00&cu=INR&tn=EasyStay%20t1%20202612");
  });

  test("it asks for that month's rent with electricity, and names the place when the owner has no name", () => {
    const s = stay({ electricity: { "202612": 450 } }, [], { ownerName: "" });
    expect(payRentUri(s, "202612")).toBe("upi://pay?pa=ravi.kumar@okhdfc&pn=Sunrise%20PG&am=8450.00&cu=INR&tn=EasyStay%20t1%20202612");
    expect(payRentUri(s, "202611")).toContain("&am=8000.00&");
  });

  test("a UTR is exactly 12 digits", () => {
    expect(UTR_PATTERN.test("123456789012")).toBe(true);
    expect(UTR_PATTERN.test("12345678901")).toBe(false);
    expect(UTR_PATTERN.test("1234567890123")).toBe(false);
    expect(UTR_PATTERN.test("12345678901a")).toBe(false);
  });
});

describe("complaints from the tenant's side", () => {
  test("a resolved complaint can be reopened for 7 days, and only a resolved one", () => {
    const resolvedAt = at(2026, 12, 6, 10);
    expect(canReopen({ status: "RESOLVED", resolvedAt }, resolvedAt + 6 * DAY_MS)).toBe(true);
    expect(canReopen({ status: "RESOLVED", resolvedAt }, resolvedAt + 7 * DAY_MS)).toBe(true);
    expect(canReopen({ status: "RESOLVED", resolvedAt }, resolvedAt + 7 * DAY_MS + 1)).toBe(false);
    expect(canReopen({ status: "OPEN", resolvedAt: null }, NOW)).toBe(false);
    expect(canReopen({ status: "RESOLVED", resolvedAt: null }, NOW)).toBe(false);
  });
});

describe("what the Worker says", () => {
  test("its codes become something to tell the tenant", () => {
    expect(stayErrorFor("invalid_code").kind).toBe("inviteInvalid");
    expect(stayErrorFor("expired").kind).toBe("inviteExpired");
    expect(stayErrorFor("caretaker_here").kind).toBe("caretakerHere");
    expect(stayErrorFor("is_caretaker").kind).toBe("isCaretaker");
    expect(stayErrorFor("busy").kind).toBe("busy");
    expect(stayErrorFor("is_caretaker").message).toBe("You look after a place for its owner as a caretaker, so you can’t also join a stay as a tenant. Ask the owner who added you to remove you first.");
    expect(stayErrorFor("utr_used").message).toMatch(/already used/);
    expect(stayErrorFor("already_sent").kind).toBe("rentAlreadySent");
    expect(stayErrorFor("bad_date").kind).toBe("invalidMoveOutDate");
    expect(stayErrorFor("something_new")).toBeInstanceOf(StayError);
    expect(stayErrorFor("something_new").kind).toBe("network");
  });
});

describe("where a notification leads", () => {
  const n = (kind: string, title = "", propertyId: string | null = null) => ({ kind, title, propertyId });

  test("the tenant's rent notices open the Rent tab, the owner's open the rent page", () => {
    for (const kind of ["rent_due", "rent_confirmed", "rent_not_received"]) expect(inboxHref(n(kind), false)).toBe("/my-stay/rent");
    expect(inboxHref(n("rent_sent"), true)).toBe("/manage/rent");
    expect(inboxHref(n("rent"), true)).toBe("/manage/rent");
  });

  test("a complaint notice goes to the side it was written for", () => {
    for (const title of ["Owner replied", "Complaint resolved", "Complaint in progress"]) expect(inboxHref(n("complaint", title), true)).toBe("/my-stay#complaints");
    expect(inboxHref(n("complaint", "New complaint: Plumbing"), false)).toBe("/manage/complaints");
    expect(inboxHref(n("complaint", "Complaint about your caretaker"), true)).toBe("/manage/complaints");
  });

  test("a new place opens its listing; a plan notice has nowhere to go for a non-owner", () => {
    expect(inboxHref(n("new_listing", "New PG in Kondapur", "p9"), false)).toBe("/properties/p9");
    expect(inboxHref(n("alert_summary"), false)).toBe("/properties");
    expect(inboxHref(n("plan"), false)).toBeNull();
    expect(inboxHref(n("plan"), true)).toBe("/manage/plans");
    expect(inboxHref(n("visit", "", "p9"), false)).toBe("/properties/p9");
    expect(inboxHref(n("visit", "", "p9"), true)).toBe("/manage/visits");
    expect(inboxHref(n("notice"), false)).toBe("/my-stay");
  });
});

describe("food photos", () => {
  const today = foodDayKey(NOW);
  const daysAgo = (n: number) => foodDayKey(foodDayStart(today) - n * DAY_MS + DAY_MS / 2);

  test("a day key is the local day, and reads back to its midnight", () => {
    expect(today).toBe("20261212");
    expect(foodDayStart(today)).toBe(at(2026, 12, 12));
    expect(daysAgo(1)).toBe("20261211");
    expect(foodDayKey(at(2027, 1, 1, 23))).toBe("20270101");
  });

  test("only well-formed days, the four meals and https links are read", () => {
    expect(
      foodPhotosFromFirestore({
        "20261212": { BREAKFAST: "https://files.example/b.jpg", BRUNCH: "https://files.example/x.jpg", DINNER: "http://files.example/d.jpg", LUNCH: 7 },
        today: { LUNCH: "https://files.example/l.jpg" },
        "20261211": { SNACKS: `https://files.example/${"a".repeat(600)}` },
        "20261210": "nope",
      }),
    ).toEqual({ "20261212": { BREAKFAST: "https://files.example/b.jpg" } });
    expect(foodPhotosFromFirestore(undefined)).toEqual({});
  });

  test("the last week is kept, newest first, and never a day ahead", () => {
    const photos = Object.fromEntries([0, 1, FOOD_PHOTO_DAYS - 1, FOOD_PHOTO_DAYS, 30].map((n) => [daysAgo(n), { LUNCH: `https://files.example/${n}.jpg` }]));
    photos["20261213"] = { LUNCH: "https://files.example/tomorrow.jpg" };
    expect(recentFoodDays(photos, NOW)).toEqual([today, daysAgo(1), daysAgo(FOOD_PHOTO_DAYS - 1)]);
  });

  test("adding a photo keeps the other meals and drops days older than a week", () => {
    const before: FoodPhotos = { [today]: { BREAKFAST: "https://files.example/b.jpg" }, [daysAgo(8)]: { LUNCH: "https://files.example/old.jpg" } };
    const after = withFoodPhoto(before, today, "DINNER", "https://files.example/d.jpg", NOW);
    expect(after).toEqual({ [today]: { BREAKFAST: "https://files.example/b.jpg", DINNER: "https://files.example/d.jpg" } });
    expect(before[today]).toEqual({ BREAKFAST: "https://files.example/b.jpg" }); // not changed in place
  });

  test("removing a day's only photo removes the day", () => {
    const before: FoodPhotos = { [today]: { BREAKFAST: "https://files.example/b.jpg" }, [daysAgo(1)]: { LUNCH: "https://files.example/l.jpg" } };
    expect(withFoodPhoto(before, today, "BREAKFAST", null, NOW)).toEqual({ [daysAgo(1)]: { LUNCH: "https://files.example/l.jpg" } });
    expect(foodPhotosToFirestore(withFoodPhoto(before, daysAgo(1), "LUNCH", null, NOW))).toEqual({ [today]: { BREAKFAST: "https://files.example/b.jpg" } });
  });
});
