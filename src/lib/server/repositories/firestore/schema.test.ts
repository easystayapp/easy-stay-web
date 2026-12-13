import { expect, test } from "vitest";
import type { City } from "@/lib/domain/content";
import { cityIndex, propertyIn } from "./schema";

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
