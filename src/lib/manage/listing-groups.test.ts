import { describe, expect, it } from "vitest";
import { groupListings } from "./listing-groups";

const l = (id: string, title: string, managedInApp = true) => ({ id, title, managedInApp });
const dash = (name: string, rooms: [number: string, listingId: string | null][]) =>
  ({ buildings: [{ building: { id: "b1", name }, units: rooms.map(([number, listingId]) => ({ unit: { type: "ROOM", number, listingId } })) }] }) as never;

describe("groupListings", () => {
  it("puts each room under its property, by room name, and leaves other listings alone", () => {
    const items = [l("p10", "Old name · Room 10"), l("solo", "2BHK flat · Madhapur", false), l("p2", "Old name · Room 2")];
    const groups = groupListings(items, dash("Sunrise PG", [["2", "p2"], ["10", "p10"], ["3", null]]));
    expect(groups.map((g) => [g.name, g.rows.map((r) => r.room)])).toEqual([
      ["Sunrise PG", ["Room 2", "Room 10"]],
      [null, [null]],
    ]);
  });

  it("reads the property from the title until the rooms have loaded", () => {
    const groups = groupListings([l("a", "Sunrise PG · Room 1"), l("b", "Sunrise PG · Room 2"), { ...l("c", "Lakeview"), room: "Flat 4" }, l("d", "No separator")], null);
    expect(groups.map((g) => [g.name, g.rows.map((r) => r.room)])).toEqual([
      ["Sunrise PG", ["Room 1", "Room 2"]],
      ["Lakeview", ["Flat 4"]],
      [null, [null]],
    ]);
  });
});
