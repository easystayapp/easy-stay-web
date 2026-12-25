import { describe, expect, it } from "vitest";
import { emptySummary } from "@/lib/domain/rating";
import { collapseRooms, propertyName } from "@/lib/domain/rooms";
import { emptyFilters } from "@/lib/domain/search";
import type { Property } from "@/lib/domain/types";
import { getRepositories } from "../repositories";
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
  it("shows one card for the property, and its rooms floor by floor on the page", async () => {
    const repos = await getRepositories();
    const units = repos.docs<{ id: string } & Record<string, unknown>>("units");
    const r101 = await listing("Mens PG · Room 101", { unitId: "u101", rent: 6500, availableBeds: 2 });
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
    expect(page.floors.map((f) => [f.floor, f.rooms.map((r) => [r.name, r.status, r.id, r.availableBeds])])).toEqual([
      [1, [["Room 101", "available", r101.id, 2], ["Room 102", "available", r102.id, 1]]],
      [2, [["Room 201", "full", null, null], ["Room 202", "closed", null, null]]],
    ]);
  });

  it("lists the live rooms without floors when the owner's rooms can't be read", async () => {
    const a = await listing("Lake PG · Room 2", { unitId: "gone-2" });
    const b = await listing("Lake PG · Room 10", { unitId: "gone-10" });
    await listing("Lake PG · Room 3", { unitId: "gone-3", status: "paused" });
    const page = await getPropertyDetail(await getRepositories(), a.id, null);
    expect(page.floors).toEqual([{ floor: null, rooms: [expect.objectContaining({ name: "Room 2", id: a.id }), expect.objectContaining({ name: "Room 10", id: b.id })] }]);
    // A listing that stands alone has no room list.
    const solo = await listing("Independent 1BHK");
    expect((await getPropertyDetail(await getRepositories(), solo.id, null)).floors).toEqual([]);
  });
});
