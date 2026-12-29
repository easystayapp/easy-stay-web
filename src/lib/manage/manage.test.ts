import { describe, expect, test } from "vitest";
import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import { TENANT_STILL_THERE, addTenant, freeMissingSpace, makeToLet, planUnitEdit, relist, stopToLet, tenantStillThere, updateUnit, vacate, type Editor } from "./edit";
import { buildingFromFirestore, buildingToFirestore, listingFromFirestore, listingToFirestore, tenancyFromFirestore, tenancyOrNull, tenancyToFirestore, unitFromFirestore, unitToFirestore } from "./mappers";
import {
  mobileDigits,
  type Building,
  DAY_MS,
  type Listing,
  MAX_TENANTS_PER_BUILDING,
  ManageError,
  type Unit,
  type UnitSnapshot,
  WHOLE_UNIT,
  appPhone,
  bed,
  bedKeys,
  cleanFloors,
  daysOverdue,
  electricityNotCollected,
  owedForStay,
  payState,
  rentDueDate,
  unpaidOfStay,
  moveOutDay,
  nextMidnight,
  rentDueDay,
  sequenceNumbers,
  tenancyMonths,
  tenantsInBuilding,
  unpaidMonths,
} from "./models";
import { entitlement, entitlementAt, nextPlanChange, premiumEnded } from "./plans";
import { attention, buildingStats, joinDashboard, monthRent, oldestUnpaid, rentOverdue, rentSummary } from "./views";

const NOW = new Date(2026, 11, 11, 10).getTime(); // 11 Dec 2026, local time
const me: Editor = { id: "o1", ownerToolsOn: true, settings: { contact: { phone: "+91 98765 43210", whatsapp: null, method: "BOTH" }, visitSlots: ["10-12"] } };

const building = (over: Partial<Building> = {}): Building => ({
  id: "b1",
  ownerId: "o1",
  name: "Sunrise PG",
  kind: "PG",
  location: { city: "Hyderabad", state: "Telangana", locality: "Madhapur", houseNumber: "12", landmark: "", pinCode: "500081", latitude: null, longitude: null },
  gender: "ANYONE",
  photoUrls: ["a", "b", "c"],
  furnishing: null,
  food: false,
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
  electricityRate: 0,
  ...over,
});

const unit = (over: Partial<Unit> = {}): Unit => ({
  id: "u1",
  ownerId: "o1",
  buildingId: "b1",
  floor: 1,
  number: "101",
  type: "PG_HOSTEL",
  size: "SHARING_2",
  rent: 8000,
  deposit: 5000,
  beds: { A: bed(), B: bed() },
  listingId: null,
  ...over,
});

const snap = (u: Unit, listing: Listing | null = null, b = building()): UnitSnapshot => ({ unit: u, building: b, listing });
const run = (s: UnitSnapshot, e: ReturnType<typeof makeToLet>, who = me) => planUnitEdit(s, e.change, who, NOW, "newListing", e.opts);
const tenant = { name: " Asha ", phone: "9876543210", rent: 8000, deposit: 5000, joinedAt: NOW, dueDay: null };

describe("helpers", () => {
  test("bed keys follow the sharing", () => {
    expect(bedKeys("PG_HOSTEL", "SHARING_3")).toEqual(["A", "B", "C"]);
    expect(bedKeys("FLAT", "BHK_2")).toEqual([WHOLE_UNIT]);
  });
  test("room numbers continue from the first", () => {
    expect(sequenceNumbers("101", 3)).toEqual(["101", "102", "103"]);
    expect(sequenceNumbers("A-09", 2)).toEqual(["A-09", "A-10"]);
    expect(sequenceNumbers("Villa", 2)).toEqual(["Villa 1", "Villa 2"]);
  });
  test("phones are stored the app's way", () => expect(appPhone("09876543210")).toBe("+91 98765 43210"));
  test("floors are cleaned and sorted", () => {
    expect(cleanFloors([{ floor: 2, rooms: 80 }, { floor: 0, rooms: 4 }, { floor: 99, rooms: 1 }, { floor: 1, rooms: 0 }])).toEqual([
      { floor: 0, rooms: 4 },
      { floor: 2, rooms: 50 },
    ]);
  });
  test("a move-out day must be from tomorrow to 90 days ahead", () => {
    expect(moveOutDay(new Date(NOW), NOW)).toBeNull();
    expect(moveOutDay(new Date(NOW + DAY_MS), NOW)).toBe(new Date(2026, 11, 12).getTime());
    expect(moveOutDay(new Date(NOW + 91 * DAY_MS), NOW)).toBeNull();
  });
});

describe("To-Let", () => {
  test("first To-Let creates the unit's listing, live with no end date, with the owner's numbers", () => {
    const e = run(snap(unit()), makeToLet("A"));
    expect(e.newListing).toBe(true);
    expect(e.unit.listingId).toBe("newListing");
    expect(e.unit.beds.A).toEqual(bed({ toLet: true }));
    expect(e.listing).toMatchObject({
      id: "newListing",
      ownerId: "o1",
      name: "Sunrise PG · Room 101",
      status: "ACTIVE",
      publishedAt: NOW,
      expiresAt: NO_EXPIRY_MS,
      availableBeds: 1,
      availableFrom: null,
      unitId: "u1",
      totalViews: 0,
      periodViews: 0,
      visitSlots: ["10-12"],
    });
    expect(e.contact).toEqual(me.settings!.contact);
  });
  test("refused without 3 photos, on a blocked listing, and when nothing is vacant", () => {
    expect(() => run(snap(unit(), null, building({ photoUrls: ["a"] })), makeToLet())).toThrow(ManageError);
    const full = unit({ beds: { A: bed({ tenancyId: "t1" }), B: bed({ tenancyId: "t2" }) } });
    expect(() => run(snap(full), makeToLet())).toThrowError(/tenant is staying/);
    const first = run(snap(unit()), makeToLet());
    expect(() => run(snap(first.unit, { ...first.listing!, adminBlocked: true }), relist())).toThrowError(/blocked by EasyStay/);
  });
  test("stopping the last offered bed pauses the listing; a full room reads Rented", () => {
    const live = run(snap(unit()), makeToLet("A"));
    const stopped = run(snap(live.unit, live.listing), stopToLet());
    expect(stopped.listing).toMatchObject({ status: "PAUSED", availableBeds: 0 });
    expect(stopped.contact).toBeNull();
    expect(stopped.renewed).toBe(false);
  });
  test("relist offers every vacant bed, or a full room when the building keeps showing full rooms", () => {
    const e = run(snap(unit()), relist());
    expect(e.listing).toMatchObject({ status: "ACTIVE", availableBeds: 2 });
    const full = unit({ beds: { A: bed({ tenancyId: "t1" }), B: bed({ tenancyId: "t2" }) } });
    expect(() => run(snap(full), relist())).toThrow(ManageError);
    expect(run(snap(full, null, building({ showWhenFull: true })), relist()).listing).toMatchObject({ status: "ACTIVE", availableBeds: 0 });
  });
});

describe("tenants", () => {
  test("adding a tenant fills the bed and takes it offline in the same edit", () => {
    const live = run(snap(unit()), makeToLet());
    const e = run(snap(live.unit, live.listing), addTenant("u1", "A", tenant, "t1", NOW));
    expect(e.unit.beds.A).toEqual(bed({ tenancyId: "t1" }));
    expect(e.started).toMatchObject({ id: "t1", name: "Asha", phone: "+91 98765 43210", bed: "A", ownerId: "o1", buildingId: "b1", createdAt: NOW, leftAt: null, payments: {} });
    // Bed B is still offered, so the listing stays as it was, with one bed left.
    expect(e.listing).toMatchObject({ status: "ACTIVE", availableBeds: 1 });
    const both = run(snap(e.unit, e.listing), addTenant("u1", "B", tenant, "t2", NOW));
    expect(both.listing).toMatchObject({ status: "RENTED", availableBeds: 0 });
  });
  test("a taken bed and bad details are refused", () => {
    const taken = unit({ beds: { A: bed({ tenancyId: "t0" }), B: bed() } });
    expect(() => run(snap(taken), addTenant("u1", "A", tenant, "t1", NOW))).toThrow(ManageError);
    expect(() => addTenant("u1", "A", { ...tenant, phone: "123" }, "t1", NOW)).toThrow(ManageError);
  });
  test("a property's current tenants are its occupied spaces, up to 100", () => {
    const rooms = [
      unit({ id: "u1", beds: { A: bed({ tenancyId: "t1" }), B: bed() } }),
      unit({ id: "u2", beds: { A: bed({ tenancyId: "t2" }), B: bed({ tenancyId: "t3", toLet: true, from: NOW }) } }),
      unit({ id: "u3", type: "FLAT", size: "BHK_1", beds: { [WHOLE_UNIT]: bed({ tenancyId: "t4" }) } }),
      unit({ id: "u9", buildingId: "b2", beds: { A: bed({ tenancyId: "t9" }) } }),
    ];
    expect(tenantsInBuilding(rooms, "b1")).toBe(4);
    expect(tenantsInBuilding(rooms, "b2")).toBe(1);
    expect(tenantsInBuilding(rooms, "b3")).toBe(0);
    const full = Array.from({ length: 25 }, (_, i) => unit({ id: `f${i}`, size: "SHARING_4", beds: Object.fromEntries(["A", "B", "C", "D"].map((k) => [k, bed({ tenancyId: `${i}${k}` })])) }));
    expect(tenantsInBuilding(full, "b1")).toBe(MAX_TENANTS_PER_BUILDING);
  });

  test("vacating frees the bed, ends the stay, and can list it again", () => {
    const occupiedUnit = unit({ beds: { A: bed({ tenancyId: "t1" }), B: bed() } });
    const t = tenancyFromFirestore("t1", { ownerId: "o1", buildingId: "b1", unitId: "u1", bed: "A", joinedAt: NOW, createdAt: NOW });
    const e = run(snap(occupiedUnit), vacate(t, true, "MOVED_CITY"));
    expect(e).toMatchObject({ endedId: "t1", endedAt: NOW, endReason: "MOVED_CITY", newListing: true });
    expect(e.unit.beds.A).toEqual(bed({ toLet: true }));
    // Already vacated on another device: never touch a newer tenant.
    const other = unit({ beds: { A: bed({ tenancyId: "t9" }), B: bed() } });
    expect(() => run(snap(other), vacate(t, false))).toThrowError(/already vacant/);
  });
  test("a smaller sharing can't drop an occupied bed", () => {
    const u = unit({ size: "SHARING_3", beds: { A: bed(), B: bed(), C: bed({ tenancyId: "t1" }) } });
    const smaller = updateUnit({ floor: 1, number: "101", type: "PG_HOSTEL", size: "SHARING_2", rent: 8000, deposit: null });
    expect(() => run(snap(u), smaller)).toThrow(ManageError);
    const bigger = run(snap(u), updateUnit({ floor: 2, number: " 201 ", type: "PG_HOSTEL", size: "SHARING_4", rent: 9000, deposit: null }));
    expect(Object.keys(bigger.unit.beds)).toEqual(["A", "B", "C", "D"]);
    expect(bigger.unit).toMatchObject({ number: "201", floor: 2, rent: 9000 });
    expect(bigger.listing).toBeNull(); // never listed: nothing online to write
  });
});

describe("who may edit", () => {
  test("someone who is neither the owner nor a caretaker is refused", () => {
    expect(() => run(snap(unit()), makeToLet(), { ...me, id: "stranger" })).toThrow(ManageError);
  });
  test("a caretaker lists with the owner's numbers from the building", () => {
    const contact = { phone: "+91 90000 00000", whatsapp: null, method: "CALL" as const };
    const b = building({ caretakers: { c1: "Ravi" }, ownerContact: contact });
    const caretaker: Editor = { id: "c1", ownerToolsOn: false, settings: null };
    const e = planUnitEdit(snap(unit(), null, b), makeToLet().change, caretaker, NOW, "L", { publish: true });
    expect(e.contact).toEqual(contact);
    expect(e.listing?.ownerId).toBe("o1");
    expect(() => planUnitEdit(snap(unit(), null, building({ caretakers: { c1: "Ravi" } })), makeToLet().change, caretaker, NOW, "L", { publish: true })).toThrowError(/numbers are missing/);
  });
});

describe("Firestore shapes match the app", () => {
  test("a unit round-trips, with toLetCount for the rules", () => {
    const u = unit({ beds: { A: bed({ tenancyId: "t1", toLet: true, from: 5 }), B: bed({ toLet: true }) }, listingId: "L" });
    const doc = unitToFirestore(u);
    expect(doc).toMatchObject({ toLetCount: 2, beds: { A: { tenancyId: "t1", toLet: true, from: 5 }, B: { tenancyId: null, toLet: true } } });
    expect(doc.beds).not.toHaveProperty("B.from");
    expect(unitFromFirestore("u1", doc)).toEqual(u);
  });
  test("a new tenancy has exactly the app's fields", () => {
    const e = run(snap(unit()), addTenant("u1", "A", tenant, "t1", NOW));
    expect(Object.keys(tenancyToFirestore(e.started!)).sort()).toEqual(
      ["bed", "buildingId", "createdAt", "deposit", "joinedAt", "leftAt", "name", "ownerId", "payments", "phone", "rent", "unitId"].sort(),
    );
  });
  test("a listing never carries fields only EasyStay or the Worker may write", () => {
    const e = run(snap(unit()), makeToLet());
    const doc = listingToFirestore(e.listing!);
    for (const k of ["rating", "adminBlocked", "adminBlockReason", "contactCount", "featuredUntil", "dailyViews"]) expect(doc).not.toHaveProperty(k);
    expect(listingFromFirestore("newListing", doc, NOW)).toEqual(e.listing);
  });
  test("an active listing with no end date never runs out; one the app posted reads as expired past its date", () => {
    const e = run(snap(unit()), makeToLet());
    const at = (l: Listing) => listingFromFirestore("L", listingToFirestore(l), NOW + 400 * DAY_MS)?.status;
    expect(at(e.listing!)).toBe("ACTIVE");
    expect(at({ ...e.listing!, expiresAt: NOW + 15 * DAY_MS })).toBe("EXPIRED");
  });
  test("a building reads its caretakers from members", () => {
    const b = buildingFromFirestore("b1", { kind: "PG", ownerId: "o1", members: { c1: "caretaker", x: "other" }, memberNames: { c1: "Ravi" }, floors: [{ floor: 0, rooms: 3 }] });
    expect(b).toMatchObject({ caretakers: { c1: "Ravi" }, floors: [{ floor: 0, rooms: 3 }] });
    expect(buildingFromFirestore("b1", { kind: "HOTEL" })).toBeNull();
  });
  test("a building reads its food photos, and saving its details never writes them", () => {
    const b = buildingFromFirestore("b1", { kind: "PG", ownerId: "o1", foodPhotos: { "20261211": { BREAKFAST: "https://files.example/idli.jpg", TEA: "https://files.example/x.jpg" }, soon: { LUNCH: "https://files.example/y.jpg" } } });
    expect(b?.foodPhotos).toEqual({ "20261211": { BREAKFAST: "https://files.example/idli.jpg" } });
    // Details are saved with merge: a field left out keeps what its own writer saved.
    expect(buildingToFirestore(b!)).not.toHaveProperty("foodPhotos");
    expect(buildingToFirestore(b!)).not.toHaveProperty("foodMenu");
  });
});

describe("rent", () => {
  const stay = (over: Record<string, unknown>) =>
    tenancyFromFirestore("t1", { ownerId: "o1", buildingId: "b1", unitId: "u1", bed: "A", rent: 8000, joinedAt: new Date(2026, 8, 5).getTime(), createdAt: new Date(2026, 9, 20).getTime(), ...over });

  test("rent is tracked from the month the tenant was added, newest first", () => {
    expect(tenancyMonths(stay({}), NOW)).toEqual(["202612", "202611", "202610"]);
    expect(unpaidMonths(stay({ payments: { "202611": 8000 } }), NOW)).toEqual(["202612", "202610"]);
    expect(unpaidMonths(stay({ leftAt: NOW }), NOW)).toEqual([]);
  });
  test("the month's dashboard adds electricity to what is due", () => {
    const m = monthRent([stay({ payments: { "202611": 8000 }, electricity: { "202612": 350 } })], "202612", NOW);
    expect(m).toMatchObject({ expected: 8350, collected: 0, pendingAmount: 8350, roomsWithDues: 1 });
    expect(monthRent([stay({ payments: { "202611": 8000 } })], "202611", NOW)).toMatchObject({ collected: 8000, pendingAmount: 0 });
  });
  test("the dashboard counts spaces by status", () => {
    const live = run(snap(unit()), makeToLet("A"));
    const withTenant = run(snap(live.unit, live.listing), addTenant("u1", "B", tenant, "t1", NOW));
    const d = joinDashboard([building()], [withTenant.unit], [withTenant.started!], [withTenant.listing!], NOW);
    expect(d).toMatchObject({ rooms: 1, beds: 2, flats: 0, occupied: 1, toLet: 1, vacant: 1 });
    expect(d.units[0].spaces.map((s) => [s.fullName, s.status])).toEqual([
      ["Room 101 · Bed A", "toLet"],
      ["Room 101 · Bed B", "occupied"],
    ]);
    expect(d.rent).toMatchObject({ expected: 8000, pending: 8000, overdue: 0 });
  });
  test("the overview counts what waits for the owner", () => {
    const u = unit({ size: "SHARING_3", beds: { A: bed({ tenancyId: "t1" }), B: bed({ toLet: true }), C: bed() }, listingId: "p1" });
    const expired: Listing = { ...run(snap(unit()), makeToLet("A")).listing!, id: "p1", status: "EXPIRED" };
    const leaving = { date: new Date(2026, 11, 14).getTime(), givenAt: NOW, by: "TENANT", confirmed: false };
    const late = stay({ payments: { "202610": 8000, "202611": 8000 }, notice: leaving });
    const d = joinDashboard([building()], [u], [late], [expired], NOW);
    expect(attention(d, NOW)).toEqual({ overdueRent: 1, noticesToConfirm: 1, moveOutsPassed: 0, leavingSoon: 1, expiredListings: 1, vacantOffline: 1 });
    expect(buildingStats(d.buildings[0], NOW)).toEqual({ units: 1, spaces: 3, occupied: 1, toLet: 0, vacant: 2, unpaidTenants: 1, unpaidAmount: 8000 });
    expect(oldestUnpaid(stay({}), NOW)).toBe("202610");
    // December isn't late before its due day.
    expect(rentOverdue(stay({ payments: { "202610": 8000, "202611": 8000 }, dueDay: 20 }), NOW)).toBe(false);
    expect(attention(joinDashboard([building()], [u], [stay({ notice: { ...leaving, date: new Date(2026, 11, 9).getTime() } })], [], NOW), NOW)).toMatchObject({ moveOutsPassed: 1, leavingSoon: 0 });
  });
});

describe("when a month's rent is due, and what a stay still owes", () => {
  const at = (y: number, m: number, d: number, h = 10) => new Date(y, m, d, h).getTime();
  const stay = (over: Record<string, unknown>) =>
    tenancyFromFirestore("t1", { ownerId: "o1", buildingId: "b1", unitId: "u1", bed: "A", rent: 7000, joinedAt: at(2026, 11, 20), createdAt: at(2026, 11, 20), ...over });

  test("nobody is late for the month they moved in before the day they moved in", () => {
    // Joined on the 20th with rent due on the 5th: December was never due on 5 December.
    const t = stay({ dueDay: 5 });
    expect(rentDueDate(t, "202612").getDate()).toBe(20);
    expect(daysOverdue(t, "202612", at(2026, 11, 20))).toBe(0);
    expect(daysOverdue(t, "202612", at(2026, 11, 23))).toBe(3);
    expect(payState({ ...t, payments: { "202612": 7000 }, paidOn: { "202612": at(2026, 11, 20, 18) } }, "202612")).toBe("onTime");
    // From the next month on, the 5th it is.
    expect(rentDueDate(t, "202701").getDate()).toBe(5);
    expect(daysOverdue(t, "202701", at(2027, 0, 7))).toBe(2);
  });
  test("joining on the 31st (due day 28) isn't three days late on arrival, and paying that day is on time", () => {
    const t = stay({ joinedAt: at(2026, 11, 31), createdAt: at(2026, 11, 31) });
    expect(rentDueDay(t)).toBe(28);
    expect(daysOverdue(t, "202612", at(2026, 11, 31))).toBe(0);
    expect(payState({ ...t, payments: { "202612": 7000 }, paidOn: { "202612": at(2026, 11, 31, 21) } }, "202612")).toBe("onTime");
    expect(payState({ ...t, payments: { "202612": 7000 }, paidOn: { "202612": at(2027, 0, 2) } }, "202612")).toBe("late");
  });
  test("a due day after the move-in day is unchanged", () => {
    const t = stay({ joinedAt: at(2026, 11, 3), createdAt: at(2026, 11, 3), dueDay: 10 });
    expect(rentDueDate(t, "202612").getDate()).toBe(10);
    expect(daysOverdue(t, "202612", at(2026, 11, 9))).toBe(-1);
  });

  test("the months a stay didn't pay are known after move-out too", () => {
    const t = stay({ joinedAt: at(2026, 9, 5), createdAt: at(2026, 9, 5), payments: { "202610": 7000 }, leftAt: at(2026, 11, 8) });
    expect(unpaidMonths(t, NOW)).toEqual([]); // not chased once they have left (as the app does)
    expect(unpaidOfStay(t, NOW)).toEqual(["202612", "202611"]);
    expect(owedForStay(t, NOW)).toBe(14000);
    // A stay still running: the same months as unpaidMonths.
    const here = { ...t, leftAt: null };
    expect(unpaidOfStay(here, NOW)).toEqual(unpaidMonths(here, NOW));
  });

  test("an electricity share added after the month was marked paid shows as not collected", () => {
    const paid = stay({ joinedAt: at(2026, 9, 5), createdAt: at(2026, 9, 5), payments: { "202611": 7000 }, electricity: { "202611": 500 } });
    expect(electricityNotCollected(paid, "202611")).toBe(500);
    // Paid with the share, not paid at all, or no share: nothing to collect separately.
    expect(electricityNotCollected({ ...paid, payments: { "202611": 7500 } }, "202611")).toBe(0);
    expect(electricityNotCollected({ ...paid, payments: {} }, "202611")).toBe(0);
    expect(electricityNotCollected({ ...paid, electricity: {} }, "202611")).toBe(0);
    // A gap bigger than the share is a rent change since the payment, not an unpaid share.
    expect(electricityNotCollected({ ...paid, rent: 9000 }, "202611")).toBe(0);
  });
});

describe("a plan that runs out while the page is open", () => {
  const trialEnd = NOW + 2 * DAY_MS;

  test("the free premium locks at its end, without the account changing", () => {
    const loaded = entitlement(NOW, trialEnd, null);
    expect(nextPlanChange(loaded)).toBe(trialEnd);
    expect(entitlementAt(loaded, trialEnd - 1)).toMatchObject({ premiumOn: true, inTrial: true });
    const after = entitlementAt(loaded, trialEnd);
    expect(after).toMatchObject({ premiumOn: false, teamOn: false, inTrial: false, trialEnd });
    expect(nextPlanChange(after)).toBeNull();
    expect(premiumEnded(after)).toEqual({ what: "trial", at: trialEnd });
    // An earlier time never rolls it back: the account's own reading stands.
    expect(entitlementAt(after, NOW)).toBe(after);
  });

  test("a paid plan takes over from the trial, then ends too, and is named as what ended", () => {
    const planEnd = trialEnd + 30 * DAY_MS;
    const loaded = entitlement(NOW, trialEnd, { tier: "MULTI", activeUntil: planEnd });
    expect(nextPlanChange(loaded)).toBe(trialEnd);
    const paid = entitlementAt(loaded, trialEnd + 1);
    expect(paid).toMatchObject({ premiumOn: true, teamOn: true, inTrial: false });
    expect(premiumEnded(paid)).toBeNull();
    expect(nextPlanChange(paid)).toBe(planEnd);
    const over = entitlementAt(paid, planEnd);
    expect(over).toMatchObject({ premiumOn: false, teamOn: false, activePlan: null, endedPlan: { tier: "MULTI", activeUntil: planEnd } });
    expect(premiumEnded(over)).toEqual({ what: "MULTI", at: planEnd });
  });

  test("a plan used up under the trial doesn't hide that the free premium is what ended", () => {
    const e = entitlement(trialEnd + DAY_MS, trialEnd, { tier: "PREMIUM", activeUntil: NOW + DAY_MS });
    expect(premiumEnded(e)).toEqual({ what: "trial", at: trialEnd });
    expect(premiumEnded(entitlement(NOW, trialEnd, null))).toBeNull();
  });
});

describe("a mobile number typed or pasted into a 10-digit field", () => {
  test("drops the +91 or leading 0 of a pasted number instead of its last digits", () => {
    expect(mobileDigits("+91 98765 43210")).toBe("9876543210");
    expect(mobileDigits("919876543210")).toBe("9876543210");
    expect(mobileDigits("09876543210")).toBe("9876543210");
  });
  test("keeps what is typed, up to ten digits", () => {
    expect(mobileDigits("98765")).toBe("98765");
    expect(mobileDigits("98765 43210")).toBe("9876543210");
    expect(mobileDigits("98765432109")).toBe("9876543210");
    expect(mobileDigits("")).toBe("");
  });
});

describe("a bed whose tenant record doesn't load", () => {
  test("is freed only when the record is really gone, or the tenant has moved out", () => {
    expect(tenantStillThere(null)).toBe(false);
    expect(tenantStillThere({ name: "Asha", leftAt: NOW })).toBe(false);
    expect(tenantStillThere({ name: "Asha", leftAt: null })).toBe(true);
    expect(tenantStillThere({ name: "Asha" })).toBe(true); // no move-out written at all
    expect(TENANT_STILL_THERE).toBe("This tenant's record still exists. Reload the page.");
  });
  test("Mark vacant names the record the transaction has to look for", () => {
    const e = freeMissingSpace("A", "t1");
    expect(e.opts.missingTenancyId).toBe("t1");
    expect(run(snap(unit({ beds: { A: bed({ tenancyId: "t1" }), B: bed() } })), e).unit.beds.A).toEqual(bed());
    expect(() => run(snap(unit({ beds: { A: bed({ tenancyId: "t2" }), B: bed() } })), e)).toThrowError(/already vacant/);
  });
});

describe("the rent summary in the header", () => {
  const at = (y: number, m: number, d: number) => new Date(y, m, d).getTime();
  const stay = (id: string, over: Record<string, unknown>) =>
    tenancyOrNull(id, { ownerId: "o1", buildingId: "b1", unitId: "u1", bed: "A", rent: 8000, joinedAt: at(2026, 9, 5), createdAt: at(2026, 9, 5), leftAt: null, payments: { "202610": 8000, "202611": 8000 }, ...over })!;

  test("doesn't expect rent from someone who moves in next month", () => {
    const early = stay("t1", { joinedAt: at(2027, 0, 3), createdAt: NOW, payments: {} });
    expect(rentSummary([early], NOW)).toEqual({ expected: 0, collected: 0, pending: 0, overdue: 0 });
  });
  test("counts someone who paid this month and then left, so collected never passes expected", () => {
    const left = stay("t1", { leftAt: at(2026, 11, 8), payments: { "202610": 8000, "202611": 8000, "202612": 8000 } });
    const staying = stay("t2", {});
    const r = rentSummary([left, staying], NOW);
    expect(r).toEqual({ expected: 16000, collected: 8000, pending: 8000, overdue: 0 });
    expect(r.collected).toBeLessThanOrEqual(r.expected);
  });
  test("agrees with the month view, and keeps earlier months as overdue", () => {
    const all = [stay("t1", { payments: { "202610": 8000 }, electricity: { "202612": 350 } }), stay("t2", { leftAt: at(2026, 10, 20) }), stay("t3", { payments: { "202610": 8000, "202611": 8000, "202612": 8000 } })];
    const m = monthRent(all, "202612", NOW);
    expect(rentSummary(all, NOW)).toEqual({ expected: m.expected, collected: m.collected, pending: m.pendingAmount, overdue: 8000 });
  });
});

describe("documents with missing fields", () => {
  const base = { ownerId: "o1", buildingId: "b1", unitId: "u1", bed: "A", rent: 8000 };
  test("a tenancy with neither a move-in nor a created date isn't read at all", () => {
    expect(tenancyOrNull("t1", base)).toBeNull();
    expect(tenancyOrNull("t1", { ...base, joinedAt: "soon" })).toBeNull();
  });
  test("one missing date is read from the other, never as 1970", () => {
    const created = new Date(2026, 9, 20).getTime();
    expect(tenancyOrNull("t1", { ...base, joinedAt: created })).toMatchObject({ joinedAt: created, createdAt: created });
    const noMoveIn = tenancyOrNull("t1", { ...base, createdAt: created })!;
    expect(noMoveIn).toMatchObject({ joinedAt: created, createdAt: created });
    expect(tenancyMonths(noMoveIn, NOW)).toEqual(["202612", "202611", "202610"]);
    // The app and the Worker read a missing move-in day as the 1st: rent stays due then.
    expect(rentDueDay(noMoveIn)).toBe(1);
    expect(rentDueDay(tenancyOrNull("t1", { ...base, createdAt: created, dueDay: 12 })!)).toBe(12);
  });
  test("a listing with a status this site doesn't know is offline, not online", () => {
    const doc = { ...listingToFirestore(run(snap(unit()), makeToLet()).listing!), status: "SUSPENDED" };
    expect(listingFromFirestore("L", doc, NOW)?.status).toBe("PAUSED");
    expect(listingFromFirestore("L", { ...doc, status: undefined }, NOW)?.status).toBe("PAUSED");
  });
});

describe("when today ends", () => {
  test("is the next local midnight, also across a month and a year", () => {
    expect(nextMidnight(NOW)).toBe(new Date(2026, 11, 12).getTime());
    expect(nextMidnight(new Date(2026, 11, 31, 23, 59, 59).getTime())).toBe(new Date(2027, 0, 1).getTime());
    expect(nextMidnight(new Date(2026, 11, 12).getTime())).toBe(new Date(2026, 11, 13).getTime()); // midnight itself is already today
  });
});
