import { describe, expect, it } from "vitest";
import { emptySummary } from "@/lib/domain/rating";
import { collapseRooms, propertyName } from "@/lib/domain/rooms";
import { emptyFilters } from "@/lib/domain/search";
import type { Property } from "@/lib/domain/types";
import { getRepositories } from "../repositories";
import { readWhole } from "./property-page";
import { getPropertyDetail, searchProperties } from "./properties";

async function listing(title: string, over: Partial<Property> = {}) {
  const repos = await getRepositories();
  const now = new Date();
  return repos.properties.create({
    ownerId: "owner-rooms",
    type: "pg",
    sharing: "2_sharing",
    title,
    rent: 6000,
    deposit: null,
    location: { city: "Hyderabad", locality: "Madhapur", address: "", geo: null },
    photos: [],
    availableFor: "male",
    contact: { phone: "+919876543210", whatsapp: null, method: "both" },
    furnishing: null,
    food: false,
    amenities: [],
    electricity: null,
    availableFrom: null,
    description: "",
    status: "active",
    publishedAt: now,
    expiresAt: new Date(now.getTime() + 5 * 86_400_000),
    availabilityConfirmedAt: null,
    viewCount: 0,
    ratingSummary: emptySummary(),
    unitId: null,
    availableBeds: null,
    adminBlocked: false,
    adminBlockReason: null,
    featuredUntil: null,
    createdAt: now,
    updatedAt: now,
    ...over,
  });
}

describe("collapseRooms", () => {
  it("keeps one listing per property and counts its rooms and rents", () => {
    const p = (id: string, title: string, rent: number, unitId: string | null = "u") => ({ id, title, rent, unitId, ownerId: "o", location: { city: "H", locality: "M", address: "", geo: null } });
    const { items, rooms } = collapseRooms([p("a", "Mens PG · Room 102", 7000), p("x", "2BHK flat", 20000, null), p("b", "Mens PG · Room 101", 6000), p("c", "Other PG · Room 1", 5000)]);
    expect(items.map((i) => i.id)).toEqual(["a", "x", "c"]);
    expect(rooms.get("a")).toEqual({ count: 2, rentFrom: 6000, rentTo: 7000 });
    expect(rooms.get("c")).toEqual({ count: 1, rentFrom: 5000, rentTo: 5000 });
    expect(rooms.has("x")).toBe(false);
    // A listing the owner happened to name with a dot, not a room, stands alone.
    expect(propertyName({ title: "Sunny · Cosy", unitId: null })).toBe("Sunny · Cosy");
  });
});

describe("rooms of a property on the website", () => {
  it("shows one card for the property, and the room that was opened on its page", async () => {
    const repos = await getRepositories();
    const units = repos.docs<{ id: string } & Record<string, unknown>>("units");
    const r101 = await listing("Mens PG · Room 101", { unitId: "u101", rent: 6500, availableBeds: 2, availableFrom: new Date("2099-01-19T00:00:00Z") });
    const r102 = await listing("Mens PG · Room 102", { unitId: "u102", rent: 6000, availableBeds: 1 });
    const r201 = await listing("Mens PG · Room 201", { unitId: "u201", status: "rented" });
    const unit = (floor: number, number: string, listingId: string | null, taken: boolean) => ({ buildingId: "b-mens", ownerId: "owner-rooms", floor, number, type: "PG_HOSTEL", listingId, beds: { A: { tenancyId: taken ? "t1" : null }, B: { tenancyId: taken ? "t2" : null } } });
    await units.set("u101", unit(1, "101", r101.id, false));
    await units.set("u102", unit(1, "102", r102.id, false));
    await units.set("u201", unit(2, "201", r201.id, true));
    await units.set("u202", unit(2, "202", null, false));
    await units.set("other", { ...unit(0, "1", null, false), buildingId: "b-else" });

    const found = await searchProperties(repos, { ...emptyFilters("Hyderabad"), q: "Mens PG" });
    expect(found.total).toBe(1);
    expect(found.items[0]).toMatchObject({ title: "Mens PG", rooms: { count: 2, rentFrom: 6000, rentTo: 6500 } });

    const page = await getPropertyDetail(repos, r102.id, null);
    expect(page).toMatchObject({ title: "Mens PG", room: "Room 102", rent: 6000 });

    // Every room by floor: a rent, free beds and a link only for what can be taken, and never who lives there.
    await repos.docs("buildings").set("b-mens", { ownerId: "owner-rooms", kind: "PG", name: "Mens PG", city: "Hyderabad", state: "Telangana", locality: "Madhapur" });
    await units.set("u301", { ...unit(3, "301", null, true), size: "SINGLE_SHARING" });
    const whole = (await readWhole(repos, "b-mens"))!;
    expect(whole.open?.id).toBe(r102.id);
    const shut = { rent: null, freeBeds: null, availableFrom: null, listingId: null };
    expect(whole.rooms).toEqual([
      { floor: 1, name: "Room 101", sharing: "2_sharing", status: "available", rent: 6500, freeBeds: 2, availableFrom: "2099-01-19T00:00:00.000Z", listingId: r101.id },
      { floor: 1, name: "Room 102", sharing: "2_sharing", status: "available", rent: 6000, freeBeds: 1, availableFrom: null, listingId: r102.id },
      { floor: 2, name: "Room 201", sharing: "2_sharing", status: "full", ...shut },
    ]);
    expect(JSON.stringify(whole.rooms)).not.toMatch(/t1|t2|tenancy/);
    await repos.properties.update(r101.id, { status: "paused" });
    await repos.properties.update(r102.id, { status: "paused" });
    expect((await readWhole(repos, "b-mens"))!.rooms).toContainEqual({ floor: 1, name: "Room 101", sharing: "2_sharing", status: "closed", ...shut });
  });
});
