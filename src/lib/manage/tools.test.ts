import { describe, expect, test } from "vitest";
import {
  type AwayPeriod,
  type BoardNotice,
  boardExpiry,
  bookableSlots,
  complaintFromFirestore,
  complaintWaiting,
  dayKey,
  dayStart,
  liveBoard,
  placeDay,
  slotLabel,
  visitFromFirestore,
  visitNeedsAnswer,
  waitlists,
} from "./community";
import {
  EMPTY_HOUSE,
  MAX_HOUSE_WIFIS,
  cleanHouseInfo,
  copyDayToAll,
  depositHeld,
  depositRecordValid,
  houseInfoFromFirestore,
  houseInfoToFirestore,
  houseInfoValid,
  houseIsEmpty,
  menuDayOf,
  newInviteCode,
  openInvites,
  pauseDay,
  setMeal,
  UPI_ID_PATTERN,
  wifisFor,
} from "./extras";
import { type Building, DAY_MS, EMPTY_DEPOSIT, INVITE_MS, type Listing, type Tenancy, type Unit, bed } from "./models";
import { entitlement, entitlementFromUser, LAUNCH_AT } from "./plans";
import {
  type Expense,
  type MeterReading,
  type Staff,
  advanceDue,
  agreementClauses,
  agreementEnd,
  agreementFrom,
  agreementProblems,
  analytics,
  csvCell,
  expenseFromFirestore,
  expenseInputValid,
  expenseToFirestore,
  inventoryToFirestore,
  listingInsights,
  meterCostOf,
  meterProblem,
  meterReadingFromFirestore,
  meterReadingToFirestore,
  monthsUpTo,
  nextServiceAt,
  parseRate,
  periodReport,
  profitSummary,
  rateLabel,
  reportCsv,
  salaryPayment,
  splitCost,
  staffInputValid,
  staffFromFirestore,
  staffMonths,
  staffToFirestore,
  tenantDocInputValid,
  tenantsDuring,
} from "./premium";
import { joinDashboard } from "./views";

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();
const NOW = at(2026, 12, 11, 10);

const building = (over: Partial<Building> = {}): Building => ({
  id: "b1",
  ownerId: "o1",
  name: "Sunrise PG",
  kind: "PG",
  location: { city: "Hyderabad", state: "Telangana", locality: "Madhapur", houseNumber: "12", landmark: "", pinCode: "500081", latitude: null, longitude: null },
  gender: "ANYONE",
  photoUrls: [],
  furnishing: null,
  food: true,
  amenities: [],
  electricity: null,
  description: "",
  floors: [],
  createdAt: 1,
  showWhenFull: false,
  foodMenu: {},
  foodPhotos: {},
  caretakers: {},
  caretakerEmails: [],
  ownerContact: null,
  ownerName: "",
  teamUntil: 0,
  electricityRate: 850,
  ...over,
});
const unit = (over: Partial<Unit> = {}): Unit => ({ id: "u1", ownerId: "o1", buildingId: "b1", floor: 1, number: "101", type: "PG_HOSTEL", size: "SHARING_2", rent: 8000, deposit: 5000, beds: { A: bed(), B: bed() }, listingId: null, ...over });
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
  linkedUid: null,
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
const expense = (over: Partial<Expense> = {}): Expense => ({ id: "e1", ownerId: "o1", buildingId: "b1", unitId: null, category: "REPAIRS", amount: 1200, date: at(2026, 12, 2), note: "", createdBy: "o1", createdAt: at(2026, 12, 2), updatedBy: "o1", ...over });

describe("plans", () => {
  test("no trial date yet counts as the trial; after it only a paid plan unlocks", () => {
    expect(entitlement(NOW, null, null)).toMatchObject({ inTrial: true, premiumOn: true, teamOn: true });
    const ended = NOW - DAY_MS;
    expect(entitlement(NOW, ended, null)).toMatchObject({ inTrial: false, premiumOn: false, teamOn: false });
    expect(entitlement(NOW, ended, { tier: "PREMIUM", activeUntil: NOW + DAY_MS })).toMatchObject({ premiumOn: true, teamOn: false });
    expect(entitlement(NOW, ended, { tier: "MULTI", activeUntil: NOW + DAY_MS })).toMatchObject({ premiumOn: true, teamOn: true });
    expect(entitlement(NOW, ended, { tier: "MULTI", activeUntil: NOW - 1 })).toMatchObject({ premiumOn: false, teamOn: false });
  });

  test("the trial banner shows in its last 30 days unless a plan already runs past it", () => {
    const end = NOW + 10 * DAY_MS;
    expect(entitlement(NOW, end, null)).toMatchObject({ trialDaysLeft: 10, trialEnding: true });
    expect(entitlement(NOW, NOW + 90 * DAY_MS, null).trialEnding).toBe(false);
    expect(entitlement(NOW, end, { tier: "PREMIUM", activeUntil: end + DAY_MS }).trialEnding).toBe(false);
  });

  test("reads the plan fields of the user document, ignoring junk", () => {
    expect(entitlementFromUser({ trialEndsAt: NOW - 1, plan: { tier: "MULTI", activeUntil: NOW + 5 } }, NOW).teamOn).toBe(true);
    expect(entitlementFromUser({ trialEndsAt: NOW - 1, plan: { tier: "GOLD", activeUntil: NOW + 5 } }, NOW).premiumOn).toBe(false);
    expect(entitlementFromUser({}, NOW).premiumOn).toBe(true);
    expect(LAUNCH_AT).toBe(Date.UTC(2026, 11, 31, 18, 30));
  });
});

describe("property and tenant extras", () => {
  test("house info is trimmed, capped and checked", () => {
    const h = cleanHouseInfo({
      wifis: [{ floor: null, name: " Sunrise ", password: " pass " }, { floor: 2, name: " ", password: "" }],
      gateTime: " 10:30 pm ",
      rules: " No smoking ",
      contacts: [{ label: " Warden ", phone: " 98765 43210 " }, { label: "", phone: "" }],
    });
    expect(h).toEqual({ wifis: [{ floor: null, name: "Sunrise", password: "pass" }], gateTime: "10:30 pm", rules: "No smoking", contacts: [{ label: "Warden", phone: "98765 43210" }] });
    expect(houseInfoValid(h)).toBe(true);
    expect(houseInfoValid({ ...h, contacts: [{ label: "Warden", phone: "123" }] })).toBe(false);
    expect(houseInfoValid({ ...h, wifis: [{ floor: 1, name: "x".repeat(65), password: "" }] })).toBe(false);
    expect(houseInfoValid({ ...h, wifis: [{ floor: -1, name: "Up", password: "" }] })).toBe(false);
    expect(houseInfoValid({ ...h, wifis: Array.from({ length: MAX_HOUSE_WIFIS + 1 }, (_, i) => ({ floor: i, name: `F${i}`, password: "" })) })).toBe(false);
    expect(houseInfoFromFirestore(houseInfoToFirestore(h, "o1"))).toEqual(h);
    // One network for the whole place fits the app's two fields: no `wifis`, so rules from before floors still take it.
    expect(houseInfoToFirestore(h, "o1")).toEqual({ ownerId: "o1", wifiName: "Sunrise", wifiPassword: "pass", gateTime: "10:30 pm", rules: "No smoking", contacts: [{ label: "Warden", phone: "98765 43210" }] });
    expect(houseIsEmpty(EMPTY_HOUSE)).toBe(true);
    expect(houseIsEmpty(h)).toBe(false);
  });

  test("Wi-Fi by floor: the first network is mirrored for the app, and the app's one is read back", () => {
    const wifis = [
      { floor: 0, name: "Ground", password: "g1234567" },
      { floor: null, name: "Terrace", password: "t1234567" },
      { floor: 2, name: "Second", password: "s1234567" },
      { floor: 1, name: "First", password: "f1234567" },
    ];
    const h = { ...EMPTY_HOUSE, wifis };
    const d = houseInfoToFirestore(h, "o1");
    expect(d).toMatchObject({ wifiName: "Ground", wifiPassword: "g1234567", wifis });
    expect(houseInfoFromFirestore(d)).toEqual(h);
    // One network marked for a floor still needs `wifis` to keep the floor.
    expect(houseInfoToFirestore({ ...EMPTY_HOUSE, wifis: [wifis[3]] }, "o1")).toMatchObject({ wifiName: "First", wifis: [wifis[3]] });
    // Saved by the app (no `wifis`), or a list that is broken or blank.
    expect(houseInfoFromFirestore({ ownerId: "o1", wifiName: "Sunrise", wifiPassword: "pass" }).wifis).toEqual([{ floor: null, name: "Sunrise", password: "pass" }]);
    expect(houseInfoFromFirestore({ wifiName: "Sunrise", wifis: "nope" }).wifis).toEqual([{ floor: null, name: "Sunrise", password: "" }]);
    expect(houseInfoFromFirestore({ wifis: [{ floor: 99, name: "Odd", password: 5 }, { name: "", password: "" }, 7] }).wifis).toEqual([{ floor: null, name: "Odd", password: "" }]);
    expect(houseInfoFromFirestore({ wifiName: "", wifiPassword: "" }).wifis).toEqual([]);
    // A tenant on the first floor sees theirs first, then the whole place's, then the other floors lowest first.
    expect(wifisFor(wifis, 1).map((w) => w.name)).toEqual(["First", "Terrace", "Ground", "Second"]);
    expect(wifisFor(wifis, null)).toBe(wifis);
    expect(wifisFor(wifis, 7).map((w) => w.name)).toEqual(["Terrace", "Ground", "First", "Second"]);
  });

  test("a UPI ID is name@bank", () => {
    for (const ok of ["asha@okaxis", "98765.43210@ybl", "a-b_c@paytm"]) expect(UPI_ID_PATTERN.test(ok)).toBe(true);
    for (const bad of ["asha", "asha@", "@okaxis", "asha@ok axis", "a@b1"]) expect(UPI_ID_PATTERN.test(bad)).toBe(false);
  });

  test("the weekly menu: set a meal, clear it, copy a day to the week", () => {
    let menu = setMeal({}, "MON", "LUNCH", " Dal, rice ", " 1 pm ");
    expect(menu).toEqual({ MON: { LUNCH: { items: "Dal, rice", time: "1 pm" } } });
    menu = copyDayToAll(menu, "MON");
    expect(Object.keys(menu)).toHaveLength(7);
    expect(menu.SUN).toEqual(menu.MON);
    expect(setMeal(menu, "MON", "LUNCH", "  ", "").MON).toEqual({});
    expect(menuDayOf(at(2026, 12, 11))).toBe("FRI");
  });

  test("invite codes are 6 digits; only unused, unexpired ones are open", () => {
    expect(newInviteCode(() => 0)).toBe("100000");
    expect(newInviteCode(() => 899999)).toBe("999999");
    for (let i = 0; i < 50; i++) expect(newInviteCode()).toMatch(/^[1-9]\d{5}$/);
    const invite = (code: string, over = {}) => ({ code, ownerId: "o1", tenancyId: code, buildingId: "b1", createdAt: NOW, expiresAt: NOW + DAY_MS, usedBy: null, ...over });
    const open = openInvites([invite("111111"), invite("222222", { usedBy: "x" }), invite("333333", { expiresAt: NOW })], NOW);
    expect([...open.keys()]).toEqual(["111111"]);
    // A new code works for 24 hours.
    expect(INVITE_MS).toBe(DAY_MS);
  });

  test("reminders pause until a day from tomorrow to 60 days after", () => {
    expect(pauseDay(new Date(NOW), NOW)).toBeNull();
    expect(pauseDay(new Date(NOW + DAY_MS), NOW)).toBe(at(2026, 12, 12));
    expect(pauseDay(new Date(NOW + 61 * DAY_MS), NOW)).toBe(at(2027, 2, 10));
    expect(pauseDay(new Date(NOW + 62 * DAY_MS), NOW)).toBeNull();
  });

  test("deductions plus what goes back can't exceed the deposit", () => {
    const t = tenancy({ deposit: 5000 });
    const record = { receivedAt: NOW, deductions: [{ amount: 1500, reason: "Broken chair", at: NOW }], returned: 3500, returnedAt: NOW };
    expect(depositRecordValid(t, record)).toBe(true);
    expect(depositRecordValid(t, { ...record, returned: 3501 })).toBe(false);
    expect(depositRecordValid(t, { ...record, deductions: [{ amount: 1500, reason: " ", at: NOW }] })).toBe(false);
    expect(depositHeld({ ...t, depositRecord: { ...record, returned: null } })).toBe(3500);
  });
});

describe("complaints, board, visits, waitlist", () => {
  test("a complaint reads its codes; the owner owes an answer while the tenant spoke last", () => {
    const c = complaintFromFirestore("c1", { ownerId: "o1", category: "WIFI", status: "OPEN", about: "CARETAKER", lastBy: "TENANT", photos: ["p", 3], text: "No wifi", updatedAt: 5 })!;
    expect(c).toMatchObject({ category: "WIFI", aboutCaretaker: true, lastByOwner: false, photos: ["p"] });
    expect(complaintWaiting(c)).toBe(true);
    expect(complaintWaiting({ ...c, lastByOwner: true })).toBe(false);
    expect(complaintWaiting({ ...c, status: "RESOLVED" })).toBe(false);
    expect(complaintFromFirestore("c2", { category: "NOISE", status: "OPEN" })).toBeNull();
  });

  test("the board shows live notices, pinned first then newest; a notice lasts to the end of its day", () => {
    const n = (id: string, over: Partial<BoardNotice>): BoardNotice => ({ id, ownerId: "o1", buildingId: "b1", text: id, pinned: false, createdAt: 1, expiresAt: NOW + 1, ...over });
    expect(liveBoard([n("old", { createdAt: 1 }), n("new", { createdAt: 2 }), n("pin", { pinned: true }), n("gone", { expiresAt: NOW })], NOW).map((x) => x.id)).toEqual(["pin", "new", "old"]);
    expect(boardExpiry(new Date(NOW), NOW)).toBe(at(2026, 12, 12) - 1);
    expect(boardExpiry(new Date(NOW - DAY_MS), NOW)).toBeNull();
    expect(boardExpiry(new Date(NOW + 60 * DAY_MS), NOW)).not.toBeNull();
    expect(boardExpiry(new Date(NOW + 61 * DAY_MS), NOW)).toBeNull();
  });

  test("another time can be suggested from today's later slots up to 14 days ahead", () => {
    const slots = ["10-12", "14-16", "18-20"];
    expect(bookableSlots(slots, new Date(NOW), NOW)).toEqual(["14-16", "18-20"]); // 10 am now: the 10-12 slot is too close
    expect(bookableSlots(slots, new Date(NOW + DAY_MS), NOW)).toEqual(slots);
    expect(bookableSlots(slots, new Date(NOW + 15 * DAY_MS), NOW)).toEqual([]);
    expect(bookableSlots(slots, new Date(NOW - DAY_MS), NOW)).toEqual([]);
    expect(slotLabel("10-12")).toBe("10 AM – 12 PM");
    expect(slotLabel("18-20")).toBe("6 PM – 8 PM");
  });

  test("a request needs an answer until its slot is over", () => {
    const v = visitFromFirestore("p1_s1", { propertyId: "p1", status: "REQUESTED", date: at(2026, 12, 11), slot: "14-16" })!;
    expect(v.lastBySeeker).toBe(true);
    expect(visitNeedsAnswer(v, NOW)).toBe(true);
    expect(visitNeedsAnswer(v, at(2026, 12, 11, 16))).toBe(false);
    expect(visitNeedsAnswer({ ...v, status: "ACCEPTED" }, NOW)).toBe(false);
  });

  test("the waitlist is per listing, in join order, without expired entries", () => {
    const w = (uid: string, joinedAt: number, expiresAt = NOW + 1) => ({ id: `p1_${uid}`, propertyId: "p1", ownerId: "o1", uid, name: uid, joinedAt, expiresAt });
    expect(waitlists([w("b", 2), w("a", 1), w("c", 3, NOW)], NOW).get("p1")!.map((x) => x.uid)).toEqual(["a", "b"]);
  });
});

describe("who's away and meals", () => {
  const day = dayKey(new Date(NOW));
  const tenants = [tenancy({ id: "t1", name: "Asha", linkedUid: "ua" }), tenancy({ id: "t2", name: "Bina", bed: "B", linkedUid: "ub" }), tenancy({ id: "t3", name: "Chitra", unitId: "u2", linkedUid: null })];
  const away = (over: Partial<AwayPeriod>): AwayPeriod => ({ id: "a1", tenancyId: "t1", buildingId: "b1", ownerId: "o1", tenantUid: "ua", from: day, to: day + 2, note: "", createdAt: 1, ...over });

  test("day keys round-trip", () => {
    expect(day).toBe(20261211);
    expect(dayStart(day).getTime()).toBe(at(2026, 12, 11));
  });

  test("away tenants and skipped meals come off the count; tenants not on the app count as eating", () => {
    const skips = [{ tenancyId: "t2", buildingId: "b1", ownerId: "o1", tenantUid: "ub", day, meals: ["DINNER"] }];
    const d = placeDay(building(), tenants, [away({})], skips, day);
    expect(d.living).toBe(3);
    expect(d.away.map((a) => a.name)).toEqual(["Asha"]);
    expect(d.meals.find((m) => m.meal === "DINNER")).toEqual({ meal: "DINNER", eating: 1, skipping: ["Bina"], away: ["Asha"] });
    expect(d.meals.find((m) => m.meal === "LUNCH")).toMatchObject({ eating: 2, skipping: [] });
  });

  test("entries from an account that is no longer linked to the stay are ignored; no food, no meal counts", () => {
    expect(placeDay(building(), tenants, [away({ tenantUid: "someone-else" })], [], day).away).toEqual([]);
    expect(placeDay(building({ food: false }), tenants, [], [], day).meals).toEqual([]);
    expect(placeDay(building(), tenants, [away({ from: day + 1 })], [], day).away).toEqual([]);
  });
});

describe("expenses and profit", () => {
  test("profit is rent received for the months less the expenses of those months", () => {
    const tenancies = [tenancy({ payments: { "202611": 8000, "202612": 8000 } }), tenancy({ id: "t2", buildingId: "b2", payments: { "202612": 6000 } })];
    const expenses = [expense(), expense({ id: "e2", category: "WATER", amount: 300, date: at(2026, 12, 9) }), expense({ id: "e3", amount: 999, date: at(2026, 11, 20) }), expense({ id: "e4", buildingId: "b2", amount: 50 })];
    const all = profitSummary(tenancies, expenses, ["202612"]);
    expect(all).toMatchObject({ income: 14000, spent: 1550, profit: 12450, byCategory: { REPAIRS: 1250, WATER: 300 } });
    expect(all.expenses.map((e) => e.id)).toEqual(["e2", "e1", "e4"]); // newest first
    expect(profitSummary(tenancies, expenses, ["202612"], "b1")).toMatchObject({ income: 8000, spent: 1500 });
    expect(profitSummary(tenancies, expenses, monthsUpTo("202612", 2), "b1")).toMatchObject({ income: 16000, spent: 2499 });
  });

  test("an expense needs a positive whole amount and a day that isn't in the future", () => {
    const x = { unitId: null, category: "WATER" as const, amount: 300, date: new Date(NOW), note: "" };
    expect(expenseInputValid(x, NOW)).toBe(true);
    expect(expenseInputValid({ ...x, amount: 0 }, NOW)).toBe(false);
    expect(expenseInputValid({ ...x, amount: 10.5 }, NOW)).toBe(false);
    expect(expenseInputValid({ ...x, date: new Date(NOW + DAY_MS) }, NOW)).toBe(false);
    expect(expenseFromFirestore("e1", expenseToFirestore(expense()))).toEqual(expense());
  });
});

describe("electricity", () => {
  const reading = (over: Partial<MeterReading> = {}): MeterReading => ({ id: "u1_202611", ownerId: "o1", buildingId: "b1", unitId: "u1", month: "202611", previous: 100, reading: 180, rate: 850, shares: {}, by: "o1", at: NOW, photo: null, createdAt: NOW, ...over });

  test("units × rate, split equally with the leftover rupees to the first tenants", () => {
    expect(meterCostOf(80, 850)).toBe(680);
    expect(splitCost(100, ["a", "b", "c"])).toEqual({ a: 34, b: 33, c: 33 });
    expect(splitCost(100, [])).toEqual({});
    expect(rateLabel(850)).toBe("₹8.50");
    expect(rateLabel(900)).toBe("₹9");
    expect(parseRate("8,5")).toBe(850);
    expect(parseRate("0")).toBeNull();
    expect(parseRate("101")).toBeNull();
    expect(parseRate("abc")).toBeNull();
  });

  test("the month's electricity belongs to whoever lived in the room during it", () => {
    const all = [tenancy({ id: "left", leftAt: at(2026, 11, 10) }), tenancy({ id: "leftBefore", leftAt: at(2026, 10, 31) }), tenancy({ id: "joinedAfter", joinedAt: at(2026, 12, 1) }), tenancy({ id: "other", unitId: "u2" }), tenancy({ id: "stays", joinedAt: at(2026, 9, 1) })];
    expect(tenantsDuring(all, "u1", "202611").map((t) => t.id)).toEqual(["stays", "left"]);
  });

  test("a reading carries on from last month, is corrected for 24 hours and never once next month starts from it", () => {
    const x = { rate: 850, month: "202611", previous: 100, reading: 180, existing: null, before: null, after: null };
    expect(meterProblem(x, NOW)).toBeNull();
    expect(meterProblem({ ...x, rate: 0 }, NOW)).toBe("rateMissing");
    expect(meterProblem({ ...x, reading: 99 }, NOW)).toBe("invalid");
    expect(meterProblem({ ...x, month: "202701" }, NOW)).toBe("invalid");
    expect(meterProblem({ ...x, before: reading({ month: "202610", reading: 90 }) }, NOW)).toBe("invalid");
    expect(meterProblem({ ...x, before: reading({ month: "202610", reading: 100 }) }, NOW)).toBeNull();
    expect(meterProblem({ ...x, existing: reading({ createdAt: NOW - DAY_MS + 1 }) }, NOW)).toBeNull();
    expect(meterProblem({ ...x, existing: reading({ createdAt: NOW - DAY_MS }) }, NOW)).toBe("locked");
    expect(meterProblem({ ...x, existing: reading(), after: reading({ month: "202612" }) }, NOW)).toBe("locked");
  });

  test("readings round-trip; older ones without createdAt use their last save", () => {
    const r = reading({ shares: { t1: 340, t2: 340 }, photo: "https://x/m.jpg" });
    expect(meterReadingFromFirestore(meterReadingToFirestore(r))).toEqual(r);
    const old = meterReadingToFirestore(r);
    delete old.createdAt;
    expect(meterReadingFromFirestore(old)!.createdAt).toBe(r.at);
  });
});

describe("staff and inventory", () => {
  const staff = (over: Partial<Staff> = {}): Staff => ({ id: "s1", ownerId: "o1", buildingId: "b1", name: "Ravi", role: "COOK", phone: "", salary: 12000, joinedAt: at(2026, 10, 15), leftAt: null, advances: [], paid: {}, createdBy: "o1", createdAt: 1, ...over });

  test("a salary payment recovers what is still owed of advances", () => {
    const s = staff({ advances: [{ amount: 5000, at: 1, note: "" }] });
    expect(advanceDue(s)).toBe(5000);
    expect(salaryPayment(s, NOW)).toEqual({ amount: 7000, recovered: 5000, at: NOW });
    const after = { ...s, paid: { "202611": salaryPayment(s, NOW) } };
    expect(advanceDue(after)).toBe(0);
    expect(salaryPayment(after, NOW)).toEqual({ amount: 12000, recovered: 0, at: NOW });
    expect(salaryPayment(staff({ advances: [{ amount: 20000, at: 1, note: "" }] }), NOW)).toEqual({ amount: 0, recovered: 12000, at: NOW });
  });

  test("a staff phone is optional, and otherwise exactly 10 digits", () => {
    const input = (phone: string) => ({ name: "Ravi", role: "COOK" as const, phone, salary: 12000, joinedAt: new Date(NOW) });
    expect(staffInputValid(input(""))).toBe(true);
    expect(staffInputValid(input("9876543210"))).toBe(true);
    expect(staffInputValid(input("987654321"))).toBe(false);
    expect(staffInputValid(input("98765432101"))).toBe(false);
    expect(staffInputValid(input("+91 98765 43210"))).toBe(false);
    expect(staffInputValid(input("98765abcde"))).toBe(false);
  });

  test("months worked run from joining to today (or leaving), newest first", () => {
    expect(staffMonths(staff(), NOW)).toEqual(["202612", "202611", "202610"]);
    expect(staffMonths(staff({ leftAt: at(2026, 11, 5) }), NOW)).toEqual(["202611", "202610"]);
    expect(staffFromFirestore("s1", staffToFirestore(staff({ advances: [{ amount: 1, at: 2, note: "x" }], paid: { "202611": { amount: 1, recovered: 0, at: 3 } } }), "o1"))).toEqual(
      staff({ advances: [{ amount: 1, at: 2, note: "x" }], paid: { "202611": { amount: 1, recovered: 0, at: 3 } } }),
    );
  });

  test("the next service counts from the last one, or from when the item was added", () => {
    const item = { id: "i1", ownerId: "o1", buildingId: "b1", unitId: null, kind: "AC" as const, name: "", count: 1, serviceEveryDays: 90, lastServiceAt: null, createdBy: "o1", createdAt: NOW };
    expect(nextServiceAt(item)).toBe(NOW + 90 * DAY_MS);
    expect(nextServiceAt({ ...item, lastServiceAt: NOW + DAY_MS })).toBe(NOW + 91 * DAY_MS);
    expect(nextServiceAt({ ...item, serviceEveryDays: 0 })).toBeNull();
    expect(inventoryToFirestore(item, "o1")).toMatchObject({ nextServiceAt: NOW + 90 * DAY_MS, updatedBy: "o1" });
    expect(inventoryToFirestore(item, "o1")).not.toHaveProperty("remindedFor");
  });

  test("tenant documents need consent; Aadhaar keeps the last 4 digits and never a picture", () => {
    const x = { type: "ID_PROOF" as const, idKind: "AADHAAR" as const, idLast4: "1234", hasFile: false, note: "", consent: true };
    expect(tenantDocInputValid(x)).toBe(true);
    expect(tenantDocInputValid({ ...x, consent: false })).toBe(false);
    expect(tenantDocInputValid({ ...x, hasFile: true })).toBe(false);
    expect(tenantDocInputValid({ ...x, idLast4: "" })).toBe(false);
    expect(tenantDocInputValid({ ...x, idKind: "PAN", idLast4: "" })).toBe(false); // needs a picture
    expect(tenantDocInputValid({ ...x, idKind: "PAN", idLast4: "", hasFile: true })).toBe(true);
    expect(tenantDocInputValid({ ...x, idKind: null })).toBe(false);
    expect(tenantDocInputValid({ type: "AGREEMENT", idKind: null, idLast4: "", hasFile: true, note: "", consent: true })).toBe(true);
  });
});

describe("analytics and reports", () => {
  const listing = { id: "p1", totalViews: 120, contactCount: 9, unitId: "u1", publishedAt: at(2026, 10, 1), status: "ACTIVE" } as Listing;
  const tenancies = [
    tenancy({ id: "t1", name: "Asha", payments: { "202610": 8000, "202611": 8000 }, paidOn: { "202610": at(2026, 10, 4), "202611": at(2026, 11, 9) } }),
    tenancy({ id: "t2", name: "=Bina", bed: "B", joinedAt: at(2026, 11, 20), createdAt: at(2026, 11, 20), payments: {} }),
  ];
  const d = joinDashboard([building()], [unit({ beds: { A: bed({ tenancyId: "t1" }), B: bed({ tenancyId: "t2" }) } })], tenancies, [], NOW);
  const expenses = [expense({ amount: 1000, date: at(2026, 11, 3), note: "Tap, kitchen" }), expense({ id: "e2", amount: 500, date: at(2026, 12, 1) })];

  test("twelve months of rent, expenses and occupancy, and how often rent came on time", () => {
    const a = analytics(d, expenses, NOW);
    expect(a.months).toHaveLength(12);
    expect(a.months.at(-1)).toMatchObject({ month: "202612", expected: 16000, collected: 0, expenses: 500, profit: -500, occupied: 2, spaces: 2, occupancy: 1 });
    expect(a.months.at(-2)).toMatchObject({ month: "202611", expected: 16000, collected: 8000, expenses: 1000, occupied: 2 });
    expect(a.months.at(-3)).toMatchObject({ month: "202610", collected: 8000, occupied: 1, occupancy: 0.5 });
    expect(a).toMatchObject({ occupiedNow: 2, spacesNow: 2, occupancyNow: 1, onTime: 1, late: 1, onTimeRate: 0.5 });
    expect(a.collectedVsLastMonth).toEqual({ current: 0, previous: 8000, rate: -1 });
    expect(a.collectedYearToDate).toMatchObject({ current: 16000, previous: 0, rate: null });
    expect(a.collectionRate).toBeCloseTo(16000 / 40000);
    expect(a.perProperty).toHaveLength(1);
    expect(analytics(d, expenses, NOW, "b1").perProperty).toEqual([]);
  });

  test("a listing's funnel counts tenants added since it was last posted", () => {
    const visits = [visitFromFirestore("p1_a", { propertyId: "p1", status: "DONE" })!, visitFromFirestore("p1_b", { propertyId: "p1", status: "CANCELLED" })!, visitFromFirestore("p2_a", { propertyId: "p2", status: "DONE" })!];
    expect(listingInsights(listing, visits, tenancies)).toEqual({ views: 120, contacts: 9, visitRequests: 2, visited: 1, movedIn: 2 });
  });

  test("the report lists income, expenses and dues for the months, and its CSV can't run a formula", () => {
    const r = periodReport(d, expenses, ["202611", "202612"], NOW, "Nov–Dec 2026");
    expect(r).toMatchObject({ totalIncome: 8000, totalExpenses: 1500, profit: 6500, totalDues: 24000 });
    expect(r.income).toEqual([{ month: "202611", tenant: "Asha", place: "Room 101", amount: 8000, paidOn: at(2026, 11, 9) }]);
    expect(r.dues.map((x) => `${x.month} ${x.tenant}`)).toEqual(["202611 =Bina", "202612 =Bina", "202612 Asha"]);
    const csv = reportCsv(r, { category: (c) => c, month: (m) => m, date: (ms) => String(ms) });
    expect(csv).toContain("EasyStay report,Nov–Dec 2026");
    expect(csv).toContain('"Tap, kitchen"');
    expect(csv).toContain("202611,'=Bina,Room 101,8000");
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(-5)).toBe("-5"); // numbers are never prefixed
    expect(csvCell("@cmd")).toBe("'@cmd");
  });
});

describe("rent agreement", () => {
  test("is filled from the tenant and the place, checked, and ends the day before", () => {
    const a = agreementFrom(tenancy(), building(), "Room 101 · Bed A", "Meera Rao");
    expect(a).toMatchObject({ tenantName: "Asha", propertyAddress: "12, Madhapur, Hyderabad, 500081", months: 11, noticeDays: 30, dueDay: 5, signingPlace: "Hyderabad" });
    expect(agreementProblems(a)).toEqual([]);
    expect(agreementProblems({ ...a, ownerName: " ", months: 0, dueDay: 31 })).toEqual(["owner", "months", "dueDay"]);
    expect(agreementEnd(a)).toBe(at(2027, 9, 2));
    const clauses = agreementClauses({ ...a, dueDay: 3, extraTerms: " No pets. " }, { money: (n) => `Rs. ${n}`, date: (ms) => new Date(ms).toISOString().slice(0, 4) });
    expect(clauses).toHaveLength(9);
    expect(clauses[2]).toContain("Rs. 8000 per month, paid by the 3rd of each month");
    expect(clauses.at(-1)).toBe("No pets.");
  });

  test("a start on the 29th, 30th or 31st ends on the last day of a shorter month, never in the next one", () => {
    const end = (y: number, m: number, d: number, months: number) => agreementEnd({ startDate: at(y, m, d), months });
    // 11 months from the end of March 2026 run to the end of February 2027 (28 days).
    expect(end(2026, 3, 31, 11)).toBe(at(2027, 2, 28));
    expect(end(2026, 3, 30, 11)).toBe(at(2027, 2, 28));
    expect(end(2026, 3, 29, 11)).toBe(at(2027, 2, 28));
    expect(end(2026, 3, 28, 11)).toBe(at(2027, 2, 27)); // the day before, as for any other start
    expect(end(2026, 1, 31, 1)).toBe(at(2026, 2, 28));
    expect(end(2026, 5, 31, 1)).toBe(at(2026, 6, 30));
    expect(end(2026, 10, 31, 12)).toBe(at(2027, 10, 30));
  });
  test("a leap year's February has its 29th", () => {
    const end = (y: number, m: number, d: number, months: number) => agreementEnd({ startDate: at(y, m, d), months });
    expect(end(2028, 1, 31, 1)).toBe(at(2028, 2, 29));
    expect(end(2028, 1, 30, 1)).toBe(at(2028, 2, 29));
    expect(end(2028, 1, 29, 1)).toBe(at(2028, 2, 28));
    expect(end(2027, 3, 31, 11)).toBe(at(2028, 2, 29));
    expect(end(2028, 2, 29, 12)).toBe(at(2029, 2, 28));
  });
  test("a start on the 1st ends on the last day of the month before", () => {
    expect(agreementEnd({ startDate: at(2026, 3, 1), months: 11 })).toBe(at(2027, 1, 31));
    expect(agreementEnd({ startDate: at(2026, 12, 15), months: 11 })).toBe(at(2027, 11, 14));
  });
});
