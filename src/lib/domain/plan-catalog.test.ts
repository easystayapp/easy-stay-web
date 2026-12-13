import { expect, test } from "vitest";
import {
  DEFAULT_PLAN_CATALOG, byPrice, cardLines, cheapestFor, catalogProblem, discountPercent, featureInput, featureNames, newId, planById, planCatalogFromDoc, planCatalogToDoc, planFor, planInput,
} from "./plan-catalog";
import { PLAN_PRICE } from "./plans";

const cat = () => structuredClone(DEFAULT_PLAN_CATALOG);
const plan = (id: string) => planById(DEFAULT_PLAN_CATALOG, id)!;

test("the defaults are Free, Premium and Pro at today's prices, and hold together", () => {
  expect(DEFAULT_PLAN_CATALOG.plans.map((p) => [p.name, p.access, p.price])).toEqual([["Free", "FREE", 0], ["Premium", "PREMIUM", PLAN_PRICE.PREMIUM], ["Pro", "MULTI", PLAN_PRICE.MULTI]]);
  expect(catalogProblem(DEFAULT_PLAN_CATALOG)).toBeNull();
});

test("plan cards say “Everything in” the plan below and list what is added", () => {
  expect(cardLines(DEFAULT_PLAN_CATALOG, plan("free"))).toEqual(featureNames(DEFAULT_PLAN_CATALOG, plan("free")));
  expect(cardLines(DEFAULT_PLAN_CATALOG, plan("premium"))).toEqual(["Everything in Free", "Expenses, profit and export reports", "Analytics and listing insights", "Electricity bill split", "Staff and inventory", "Rent agreement and tenant documents", "Featured listing"]);
  expect(cardLines(DEFAULT_PLAN_CATALOG, plan("pro"))).toEqual(["Everything in Premium", "Caretakers: invite people to manage a property for you", "See what each caretaker changed"]);
  // Premium not offered: Pro builds on Free instead.
  const c = cat();
  c.plans[1].offered = false;
  expect(cardLines(c, c.plans[2])[0]).toBe("Everything in Free");
});

test("plans are listed cheapest first", () => {
  const c = cat();
  c.plans[2].price = 299;
  expect(byPrice(c.plans).map((p) => p.id)).toEqual(["free", "pro", "premium"]);
});

test("an owner's plan is the one they bought, else the original plan of their level, else the cheapest", () => {
  const c = cat();
  c.plans.push({ ...c.plans[1], id: "starter", name: "Starter", price: 299, was: null });
  expect(planFor(c, "PREMIUM", "starter")?.id).toBe("starter");
  // Activated before the catalog: they bought Premium, not the cheaper Starter added since.
  expect(planFor(c, "PREMIUM", null)?.id).toBe("premium");
  // A plan id that doesn't match their access is ignored.
  expect(planFor(c, "PREMIUM", "pro")?.id).toBe("premium");
  expect(planFor({ ...c, plans: c.plans.filter((p) => p.id !== "premium") }, "PREMIUM", null)?.id).toBe("starter");
  expect(cheapestFor(c, "PREMIUM")?.id).toBe("starter");
  expect(planFor(c, "GOLD", null)).toBeNull();
});

test("discount is worked out from the two prices, and is null without an offer", () => {
  expect(discountPercent({ price: 499, was: 1999 })).toBe(75);
  expect(discountPercent({ price: 499, was: null })).toBeNull();
});

test("a feature needs a name not already used", () => {
  expect(featureInput({ name: "  Late   fee alerts ", note: "" }, DEFAULT_PLAN_CATALOG.features)).toEqual({ ok: true, value: { name: "Late fee alerts", note: null } });
  const r = featureInput({ name: "featured listing" }, DEFAULT_PLAN_CATALOG.features);
  expect(!r.ok && r.errors).toEqual({ name: expect.stringMatching(/already/) });
});

test("a plan is checked field by field", () => {
  const ok = planInput({ name: "Starter", access: "PREMIUM", price: "299", was: "", featureIds: ["featured", "listings", "nope"] }, DEFAULT_PLAN_CATALOG, null);
  // Features come back in the catalog's order, unknown ids dropped.
  expect(ok).toEqual({ ok: true, value: { name: "Starter", access: "PREMIUM", price: 299, was: null, featureIds: ["listings", "featured"], offered: true } });
  const bad = planInput({ name: "pro", access: "GOLD", price: 0, was: 0, featureIds: [] }, DEFAULT_PLAN_CATALOG, null);
  expect(!bad.ok && Object.keys(bad.errors).sort()).toEqual(["access", "featureIds", "name", "price"]);
  const was = planInput({ name: "X", access: "MULTI", price: 500, was: 400, featureIds: ["listings"] }, DEFAULT_PLAN_CATALOG, null);
  expect(!was.ok && Object.keys(was.errors)).toEqual(["was"]);
});

test("the Free plan keeps its access and ₹0 whatever is sent", () => {
  const r = planInput({ name: "Basic", access: "MULTI", price: 999, was: 2000, featureIds: ["listings"] }, DEFAULT_PLAN_CATALOG, plan("free"));
  expect(r).toEqual({ ok: true, value: { name: "Basic", access: "FREE", price: 0, was: null, featureIds: ["listings"], offered: true } });
});

test("the catalog must keep its Free plan and a plan for each paid access level", () => {
  const c = cat();
  expect(catalogProblem({ ...c, plans: c.plans.filter((p) => p.id !== "pro") })).toMatch(/caretakers/);
  expect(catalogProblem({ ...c, plans: c.plans.filter((p) => p.id !== "free") })).toMatch(/Free plan/);
});

test("stored catalog round-trips; a broken one falls back to the defaults", () => {
  expect(planCatalogFromDoc(planCatalogToDoc(DEFAULT_PLAN_CATALOG))).toEqual(DEFAULT_PLAN_CATALOG);
  expect(planCatalogFromDoc(null)).toEqual(DEFAULT_PLAN_CATALOG);
  const doc = planCatalogToDoc(DEFAULT_PLAN_CATALOG) as { plans: Record<string, unknown>[]; features: unknown[] };
  // A plan pointing at a deleted feature just loses it; a broken feature is left out.
  doc.features = [...doc.features.slice(1), { id: "Bad Id", name: "x" }];
  expect(planCatalogFromDoc(doc).plans[0].featureIds).not.toContain("listings");
  doc.plans = doc.plans.filter((p) => p.id !== "free");
  expect(planCatalogFromDoc(doc)).toEqual(DEFAULT_PLAN_CATALOG);
});

test("new ids come from the name and never repeat", () => {
  expect(newId("Starter plan!", [])).toBe("starter-plan");
  expect(newId("Pro", ["pro", "pro-2"])).toBe("pro-3");
  expect(newId("₹₹", [])).toBe("item");
});
