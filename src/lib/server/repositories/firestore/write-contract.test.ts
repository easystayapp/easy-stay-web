/**
 * The website's write contract with the app (WEBSITE_DEVELOPER_GUIDE.md): fields
 * the Worker or EasyStay own are read, never written.
 */
import { expect, test } from "vitest";
import type { City } from "@/lib/domain/content";
import type { Rating } from "@/lib/domain/types";
import { makeProperty, makeUser } from "@/test/factories";
import { cityIndex, ownerOut, propertyOut, ratingOut } from "./schema";

const idx = cityIndex([{ id: "hyd", name: "Hyderabad", label: "Hyderabad", state: "Telangana" } as City]);

const NEVER_ON_PROPERTY = ["rating", "unitId", "availableBeds", "contactCount", "featuredUntil", "adminBlocked", "adminBlockReason", "adminBlockNotified"];

test("propertyOut never writes Worker or EasyStay fields", () => {
  const p = makeProperty({ adminBlocked: true, adminBlockReason: "x", featuredUntil: new Date(), unitId: "u1", availableBeds: 2 });
  const out = propertyOut(p, idx);
  for (const k of NEVER_ON_PROPERTY) expect(out).not.toHaveProperty(k);
});

test("ratingOut never writes verified", () => {
  const r: Omit<Rating, "id"> = {
    propertyId: "p1",
    userId: "s1",
    authorName: "Asha",
    relation: "visited",
    scores: { property: 4, owner: 5, environment: 4, value: 4, food: null },
    combined: 4.25,
    review: "",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  expect(ratingOut(r)).not.toHaveProperty("verified");
});

test("ownerOut never writes role, plan or Worker fields", () => {
  const out = ownerOut(makeUser("o1", true).owner!);
  for (const k of ["role", "plan", "trialEndsAt", "superAdmin", "contacted", "activeTenancyId", "teamUntil", "members"]) {
    expect(out).not.toHaveProperty(k);
  }
});
