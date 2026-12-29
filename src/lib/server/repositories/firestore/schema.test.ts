import { expect, test } from "vitest";
import { NO_EXPIRY_MS } from "@/lib/domain/catalog";
import type { City } from "@/lib/domain/content";
import { makeProperty, makeUser } from "@/test/factories";
import { amenitiesOut, cityIn, cityIndex, cityOut, ownerSettingsStored, propertyIn, propertyOut, userIn } from "./schema";

const idx = cityIndex([{ id: "hyd", name: "Hyderabad", label: "Hyderabad", state: "Telangana" } as City]);

test("propertyIn reads adminBlocked, adminBlockReason, featuredUntil", () => {
  const p = propertyIn(
    "p1",
    { type: "PG_HOSTEL", status: "ACTIVE", ownerId: "o1", city: "Hyderabad", adminBlocked: true, adminBlockReason: "Fake photos", featuredUntil: 1798761600000 },
    null,
    idx,
  )!;
  expect(p.adminBlocked).toBe(true);
  expect(p.adminBlockReason).toBe("Fake photos");
  expect(p.featuredUntil?.getTime()).toBe(1798761600000);
});

test("missing block and featured fields read as not blocked, not featured", () => {
  const q = propertyIn("p2", { type: "ROOM", status: "ACTIVE", ownerId: "o1", city: "Hyderabad" }, null, idx)!;
  expect([q.adminBlocked, q.adminBlockReason, q.featuredUntil]).toEqual([false, null, null]);
});

test("visit slots are read from the listing, keeping only the app's own times", () => {
  const doc = { type: "ROOM", status: "ACTIVE", ownerId: "o1", city: "Hyderabad" };
  expect(propertyIn("p3", { ...doc, visitSlots: ["10-12", "bogus", "18-20", 7] }, null, idx)!.visitSlots).toEqual(["10-12", "18-20"]);
  // A listing without slots takes no visit requests.
  expect(propertyIn("p4", doc, null, idx)!.visitSlots).toEqual([]);
});

test("a status the web doesn't know never reads as live", () => {
  const doc = { type: "ROOM", ownerId: "o1", city: "Hyderabad" };
  for (const status of ["UNDER_REVIEW", "", undefined, 7]) expect(propertyIn("p5", { ...doc, status }, null, idx)!.status).toBe("paused");
  expect(propertyIn("p5", { ...doc, status: "ACTIVE" }, null, idx)!.status).toBe("active");
});

test("amenity codes the web doesn't know are kept when it rewrites a listing's amenities", () => {
  const stored = ["WIFI", "GEYSER", "AC", "POWER_BACKUP", 7];
  // What the web shows of them.
  expect(propertyIn("p6", { type: "ROOM", status: "ACTIVE", ownerId: "o1", city: "Hyderabad", amenities: stored }, null, idx)!.amenities).toEqual(["wifi", "ac"]);
  // The owner unticks AC and ticks parking on the web: the app's own codes stay.
  expect(amenitiesOut(["wifi", "parking"], stored)).toEqual(["WIFI", "PARKING", "GEYSER", "POWER_BACKUP"]);
  expect(amenitiesOut([], stored)).toEqual(["GEYSER", "POWER_BACKUP"]);
  expect(amenitiesOut(["wifi"], undefined)).toEqual(["WIFI"]);
  expect(amenitiesOut(["wifi"], ["GEYSER", "GEYSER"])).toEqual(["WIFI", "GEYSER"]);
});

test("turning owner tools off and on again keeps every stored setting, the app's own included", () => {
  const owner = makeUser("o1", true).owner!;
  const live = { contactNumber: "+91 98765 43210", enquiryAlerts: false, rentReminders: true, upiId: "asha@upi", expiryReminders: true };
  // Off: the whole map is parked, with the web's values on top.
  const parked = ownerSettingsStored({ ownerSettings: live }, { ...owner, enabled: false });
  expect(parked).toMatchObject({ enquiryAlerts: false, rentReminders: true, upiId: "asha@upi", contactNumber: "+91 98765 43210", newRating: true });
  // On again: what was parked comes back; a default never replaces a choice made in the app.
  const back = ownerSettingsStored({ ownerSettingsOff: parked }, owner, true);
  expect(back).toMatchObject({ enquiryAlerts: false, rentReminders: true, upiId: "asha@upi" });
  expect(userIn("o1", { ownerSettings: back }).owner).toMatchObject({ enabled: true, contactPhone: "+919876543210" });
});

test("owner settings get the app's defaults only when none are stored at all", () => {
  const owner = makeUser("o1", true).owner!;
  expect(ownerSettingsStored({}, owner, true)).toMatchObject({ enquiryAlerts: true, rentReminders: true });
  expect(ownerSettingsStored(undefined, owner)).not.toHaveProperty("enquiryAlerts");
  // Settings parked before whole maps were kept have none of the app's fields: defaults fill in.
  expect(ownerSettingsStored({ ownerSettingsOff: { contactNumber: "+91 90000 00001" } }, owner, true)).toMatchObject({ enquiryAlerts: true, contactNumber: "+91 98765 43210" });
  // Live settings win over anything still parked, and are never given defaults again.
  expect(ownerSettingsStored({ ownerSettings: { rentReminders: false }, ownerSettingsOff: { rentReminders: true } }, owner, true)).toMatchObject({ rentReminders: false });
  expect(ownerSettingsStored({ ownerSettings: { upiId: "x" } }, owner, true)).not.toHaveProperty("enquiryAlerts");
});

test("a city stored in another letter case is still the catalog's city, on the way in and out", () => {
  const cities = cityIndex([{ id: "mumbai", name: "Mumbai Metropolitan Region (MMR)", label: "Mumbai", state: "Maharashtra" } as City]);
  for (const stored of ["Mumbai Metropolitan Region (MMR)", "mumbai metropolitan region (mmr)", " MUMBAI METROPOLITAN REGION (MMR) "]) expect(cityIn(stored, cities)).toBe("Mumbai");
  // A city the catalog doesn't have is kept as stored.
  expect(cityIn("Panaji", cities)).toBe("Panaji");
  expect(cityIn(undefined, cities)).toBe("");
  for (const label of ["Mumbai", "mumbai", "MUMBAI METROPOLITAN REGION (MMR)"]) expect(cityOut(label, cities)).toEqual({ city: "Mumbai Metropolitan Region (MMR)", state: "Maharashtra" });
  expect(cityOut("Panaji", cities)).toEqual({ city: "Panaji", state: "" });
});

test("a listing with no end date is stored with one far ahead, which the app and its Worker need, and reads back as none", () => {
  const live = makeProperty({ expiresAt: null });
  const stored = propertyOut(live, idx);
  expect(stored.expiresAt).toBe(NO_EXPIRY_MS);
  expect(propertyIn("p1", stored, null, idx)!.expiresAt).toBeNull();
  const end = new Date("2027-01-04T00:00:00Z");
  expect(propertyIn("p1", propertyOut({ ...live, expiresAt: end }, idx), null, idx)!.expiresAt).toEqual(end);
  // Never published: no date at all.
  expect(propertyOut({ ...live, publishedAt: null }, idx).expiresAt).toBe(0);
});
