import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { DEFAULT_PLAN_CATALOG, byCategory, planById } from "@/lib/domain/plan-catalog";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { adminPlanCatalog, createFeature, createPlan, deleteFeature, deletePlan, getPlanCatalog, reorderFeatures, resetFeatures, updateFeature, updatePlan } from "./plan-catalog";

const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
const NOW = Date.UTC(2026, 11, 13, 6, 30);
const starter = { name: "Starter", access: "PREMIUM", price: 299, was: null, featureIds: ["listings", "reports"], offered: true };

let repos: Repositories;
beforeEach(async () => {
  repos = createMemoryRepositories();
  await repos.docs("config").delete("plans");
  await repos.docs("users").set("a1", { name: "Asha (team)", role: "seeker" });
});

const notes = async (action: string) =>
  (await repos.docs<{ id: string; action: string; note: string | null }>("auditLog").query({ where: [["action", "==", action]], limit: 50 })).map((e) => e.note);

test("until someone saves, everyone gets the default Free, Premium and Pro", async () => {
  expect(await getPlanCatalog(repos)).toEqual(DEFAULT_PLAN_CATALOG);
  expect(await adminPlanCatalog(repos, admin)).toEqual({ catalog: DEFAULT_PLAN_CATALOG, updatedAt: null, updatedBy: null });
});

test("only the team can change the catalog", async () => {
  await expect(adminPlanCatalog(repos, stranger)).rejects.toMatchObject({ code: "forbidden" });
  await expect(createPlan(repos, stranger, starter)).rejects.toMatchObject({ code: "forbidden" });
  await expect(deleteFeature(repos, stranger, "featured")).rejects.toMatchObject({ code: "forbidden" });
});

test("a plan is created, listed by price, edited and deleted", async () => {
  const made = await createPlan(repos, admin, starter, { now: NOW });
  expect(made.catalog.plans.map((p) => p.id)).toEqual(["free", "starter", "premium", "pro"]);
  expect(made).toMatchObject({ updatedAt: NOW, updatedBy: { uid: "a1", name: "Asha (team)" } });

  const edited = await updatePlan(repos, admin, "starter", { ...starter, price: 349, offered: false });
  expect(planById(edited.catalog, "starter")).toMatchObject({ price: 349, offered: false });
  expect(await notes("plan.update")).toContain("₹299 → ₹349; no longer offered");

  const gone = await deletePlan(repos, admin, "starter");
  expect(planById(gone.catalog, "starter")).toBeNull();
  expect(planById(await getPlanCatalog(repos), "starter")).toBeNull();
});

test("the Free plan and the last plan of an access level can't be deleted", async () => {
  await expect(deletePlan(repos, admin, "free")).rejects.toMatchObject({ code: "invalid_input" });
  await expect(deletePlan(repos, admin, "pro")).rejects.toMatchObject({ code: "invalid_input", message: expect.stringMatching(/caretakers/) });
  await createPlan(repos, admin, { ...starter, name: "Team", access: "MULTI", price: 1499 });
  await expect(deletePlan(repos, admin, "pro")).resolves.toBeTruthy();
});

test("a bad plan is refused with its fields", async () => {
  await expect(createPlan(repos, admin, { ...starter, name: "premium", price: 0 })).rejects.toMatchObject({
    code: "invalid_input",
    details: { name: expect.any(String), price: expect.any(String) },
  });
  await expect(updatePlan(repos, admin, "nope", starter)).rejects.toMatchObject({ code: "not_found" });
});

test("a feature is created on chosen plans, renamed, moved between plans and deleted", async () => {
  let c = (await createFeature(repos, admin, { name: "Late fee alerts", category: "money", planIds: ["premium", "pro"] })).catalog;
  const ids = () => c.features.map((x) => x.id);
  // It goes at the end of its category, not of the list.
  expect(c.features.find((x) => x.id === "late-fee-alerts")).toEqual({ id: "late-fee-alerts", name: "Late fee alerts", category: "money", note: null });
  expect(ids().indexOf("late-fee-alerts")).toBe(ids().indexOf("expenses") + 1);
  expect(planById(c, "premium")!.featureIds.at(-3)).toBe("late-fee-alerts");
  expect(planById(c, "premium")!.featureIds).toContain("late-fee-alerts");
  expect(planById(c, "free")!.featureIds).not.toContain("late-fee-alerts");

  c = (await updateFeature(repos, admin, "late-fee-alerts", { name: "Late fee reminders", category: "tenants", note: "SMS on day 3", planIds: ["pro"] })).catalog;
  expect(c.features.find((x) => x.id === "late-fee-alerts")).toMatchObject({ name: "Late fee reminders", category: "tenants", note: "SMS on day 3" });
  expect(ids().indexOf("late-fee-alerts")).toBe(ids().indexOf("documents") + 1);
  expect(planById(c, "premium")!.featureIds).not.toContain("late-fee-alerts");
  expect(await notes("plan_feature.update")).toContain("renamed “Late fee alerts” → “Late fee reminders”; moved to Tenants; note changed; taken off Premium");

  c = (await deleteFeature(repos, admin, "late-fee-alerts")).catalog;
  expect(c.features.some((x) => x.id === "late-fee-alerts")).toBe(false);
  expect(planById(c, "pro")!.featureIds).not.toContain("late-fee-alerts");
});

test("a feature can't leave a plan with nothing to list", async () => {
  await updatePlan(repos, admin, "free", { name: "Free", featureIds: ["listings"] });
  await expect(deleteFeature(repos, admin, "listings")).rejects.toMatchObject({ message: expect.stringMatching(/^Free would list no features/) });
  await expect(updateFeature(repos, admin, "listings", { name: "Listings on EasyStay", category: "listings", planIds: ["premium"] })).rejects.toMatchObject({ code: "invalid_input" });
});

test("features are reordered within their categories, and each plan's features follow the new order", async () => {
  const ids = DEFAULT_PLAN_CATALOG.features.map((x) => x.id);
  const turned = [...ids].reverse();
  const c = (await reorderFeatures(repos, admin, { ids: turned })).catalog;
  expect(c.features.map((x) => x.id)).toEqual(byCategory([...DEFAULT_PLAN_CATALOG.features].reverse()).map((x) => x.id));
  expect(planById(c, "free")!.featureIds).toEqual(["safety", "visits", "listings", "rooms", "meals", "notices", "complaints", "tenants", "reminders", "rent"]);
  await expect(reorderFeatures(repos, admin, { ids: ids.slice(1) })).rejects.toMatchObject({ code: "conflict" });
});

test("reset puts back the suggested features and gives each plan those of its access level", async () => {
  await createPlan(repos, admin, starter);
  await createFeature(repos, admin, { name: "Laundry", category: "other", planIds: ["premium"] });
  await updateFeature(repos, admin, "listings", { name: "Listings", category: "property", planIds: ["free", "premium", "pro", "starter"] });
  await updatePlan(repos, admin, "premium", { name: "Premium", access: "PREMIUM", price: 599, was: null, featureIds: ["listings"], offered: true });
  const c = (await resetFeatures(repos, admin)).catalog;
  expect(c.features).toEqual(DEFAULT_PLAN_CATALOG.features);
  // Names and prices stay; features follow the access level.
  expect(planById(c, "premium")).toMatchObject({ price: 599, was: null, featureIds: planById(DEFAULT_PLAN_CATALOG, "premium")!.featureIds });
  expect(planById(c, "starter")!.featureIds).toEqual(planById(DEFAULT_PLAN_CATALOG, "premium")!.featureIds);
  expect(planById(c, "free")!.featureIds).toEqual(planById(DEFAULT_PLAN_CATALOG, "free")!.featureIds);
  expect(await notes("plan_feature.reset")).toContain("Suggested list; dropped Laundry");
  await expect(resetFeatures(repos, stranger)).rejects.toMatchObject({ code: "forbidden" });
});
