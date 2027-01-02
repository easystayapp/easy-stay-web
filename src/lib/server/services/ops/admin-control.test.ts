import { beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { NewRating, Repositories } from "@/lib/server/repositories/types";
import { LEGAL } from "../../seed/legal";
import { getCatalog, getPage } from "../content";
import { getAdminListingEdit, setAdminFeatured } from "./admin-listing-edit";
import { deleteAdminReview, listAdminReviews } from "./reviews";
import { getSiteContent, saveHomeSection, saveLegalDetails, saveWelcome } from "./site-content";
import { deleteAdminVisit, listAdminVisits } from "./visits";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
let repos: Repositories;
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).map((a) => a.action);

beforeEach(() => {
  repos = createMemoryRepositories();
});

const rating = (userId: string, combined: number, at: number, review = ""): NewRating => ({
  propertyId: "p1",
  userId,
  authorName: userId.toUpperCase(),
  relation: "visited",
  scores: { property: combined, owner: combined, environment: combined, value: combined, food: null },
  combined,
  review,
  createdAt: new Date(at),
  updatedAt: new Date(at),
});

test("the team reads reviews newest first; only a super admin removes one, with a reason, and the stars follow", async () => {
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1", title: "Sunrise PG" })] });
  await repos.ratings.upsert(rating("t1", 5, 1000, "Clean and quiet"));
  await repos.ratings.upsert(rating("t2", 1, 2000, "Abusive words"));
  await repos.properties.refreshRatingSummary("p1");
  await repos.docs<Raw>("userMeta").set("u8", { admin: true });
  const added = makeAuth("u8");

  await expect(listAdminReviews(repos, stranger, null)).rejects.toThrow("Admin access required.");
  const all = await listAdminReviews(repos, added, null);
  expect(all.items.map((r) => r.userId)).toEqual(["t2", "t1"]);
  expect(all.items[0]).toMatchObject({ listingName: "Sunrise PG", combined: 1, review: "Abusive words" });
  expect(all.canDelete).toBe(false);
  expect((await listAdminReviews(repos, admin, "p1")).canDelete).toBe(true);

  await expect(deleteAdminReview(repos, added, "p1", "t2", { reason: "abuse" })).rejects.toThrow("Only a super admin");
  await expect(deleteAdminReview(repos, admin, "p1", "t2", {})).rejects.toThrow("Say why");
  await expect(deleteAdminReview(repos, admin, "p1", "nobody", { reason: "abuse" })).rejects.toThrow("Review not found.");
  await deleteAdminReview(repos, admin, "p1", "t2", { reason: "abuse" });

  expect((await listAdminReviews(repos, admin, "p1")).items.map((r) => r.userId)).toEqual(["t1"]);
  expect((await repos.properties.get("p1"))!.ratingSummary).toMatchObject({ count: 1, average: 5 });
  expect(await audits()).toEqual(["review.delete"]);
});

test("the reviews list reads its listings in one batch, not one read each", async () => {
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1", title: "Sunrise PG" }), makeProperty({ id: "p2", ownerId: "o1", title: "Lake View" })] });
  await repos.ratings.upsert(rating("t1", 5, 1000));
  await repos.ratings.upsert({ ...rating("t2", 4, 2000), propertyId: "p2" });
  const one = vi.spyOn(repos.properties, "get");
  const many = vi.spyOn(repos.properties, "getMany");
  const { items } = await listAdminReviews(repos, admin, null);
  expect(items.map((r) => r.listingName)).toEqual(["Lake View", "Sunrise PG"]);
  expect(one).not.toHaveBeenCalled();
  expect(many).toHaveBeenCalledTimes(1);
});

test("each home page section is saved on its own and reaches the website; bad rows are refused", async () => {
  await expect(saveHomeSection(repos, stranger, { section: "faqs", items: [] })).rejects.toThrow("Admin access required.");
  const before = (await getSiteContent(repos, admin)).home;

  const d = await saveHomeSection(repos, admin, { section: "faqs", items: [{ question: " Is it free? ", answer: "Yes, for seekers." }] });
  expect(d.home.faqs).toEqual([{ question: "Is it free?", answer: "Yes, for seekers." }]);
  expect(d.home.steps).toEqual(before.steps);
  expect((await getCatalog(repos)).home.faqs).toHaveLength(1);

  await saveHomeSection(repos, admin, { section: "budgets", items: [{ label: "Under ₹8,000", minRent: null, maxRent: 8000 }] });
  await saveHomeSection(repos, admin, { section: "categories", items: [{ title: "Women only", hint: "", icon: "nope", types: ["pg", "castle"], genders: ["female"], food: true }] });
  const home = (await getSiteContent(repos, admin)).home;
  expect(home.budgets).toEqual([{ label: "Under ₹8,000", minRent: null, maxRent: 8000 }]);
  expect(home.categories).toEqual([{ title: "Women only", hint: "", icon: "pg", types: ["pg"], genders: ["female"], food: true }]);
  expect(home.faqs).toHaveLength(1);

  await expect(saveHomeSection(repos, admin, { section: "budgets", items: [{ label: "Any" }] })).rejects.toThrow("lowest or a highest");
  await expect(saveHomeSection(repos, admin, { section: "budgets", items: [{ label: "Odd", minRent: 9000, maxRent: 5000 }] })).rejects.toThrow("above the highest");
  await expect(saveHomeSection(repos, admin, { section: "faqs", items: [{ question: "Why?" }] })).rejects.toThrow("needs its answer");
  await expect(saveHomeSection(repos, admin, { section: "hero", items: [] })).rejects.toThrow("Unknown home page section.");
  expect((await getSiteContent(repos, admin)).home.budgets).toHaveLength(1);
});

test("welcome cards: one for seekers and one for owners", async () => {
  const roles = [
    { audience: "seeker", title: "Find a place", body: "Search PGs and flats." },
    { audience: "owner", title: "List a place", body: "Reach tenants directly." },
  ];
  expect((await saveWelcome(repos, admin, { roles })).welcome.roles).toEqual(roles);
  await expect(saveWelcome(repos, admin, { roles: [roles[0], roles[0]] })).rejects.toThrow("one welcome card for seekers");
  await expect(saveWelcome(repos, admin, { roles: [{ audience: "agent", title: "x", body: "y" }] })).rejects.toThrow("Each welcome card");
});

test("a locked listing says where it is changed instead", async () => {
  seed({
    users: [makeUser("o1", true)],
    properties: [makeProperty({ id: "p1", ownerId: "o1", unitId: "u1" }), makeProperty({ id: "p2", ownerId: "fo_abc" }), makeProperty({ id: "p3", ownerId: "fo_abc", unitId: "u3" }), makeProperty({ id: "p4", ownerId: "o1", unitId: "gone" })],
  });
  await repos.docs<Raw>("units").set("u1", { buildingId: "b1" });
  await repos.docs<Raw>("units").set("u3", { buildingId: "b3" });
  expect((await getAdminListingEdit(repos, admin, "p1")).manageHref).toBe("/buildings/b1/edit");
  expect((await getAdminListingEdit(repos, admin, "p2")).manageHref).toBe("/field/properties/p2");
  expect((await getAdminListingEdit(repos, admin, "p3")).manageHref).toBe("/field/buildings/b3");
  expect((await getAdminListingEdit(repos, admin, "p4")).manageHref).toBeNull();
});

test("a super admin features a live listing for a while and can stop it", async () => {
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1", status: "active" }), makeProperty({ id: "p2", ownerId: "o1", status: "paused" })] });
  await repos.docs<Raw>("userMeta").set("u9", { admin: true });
  await expect(setAdminFeatured(repos, makeAuth("u9"), "p1", { days: 7 })).rejects.toThrow("Only a super admin");
  await expect(setAdminFeatured(repos, admin, "p1", { days: 3 })).rejects.toThrow("7, 14 or 30");
  await expect(setAdminFeatured(repos, admin, "p2", { days: 7 })).rejects.toThrow("online");
  expect((await getAdminListingEdit(repos, makeAuth("u9"), "p1")).canFeature).toBe(false);

  const before = Date.now();
  const { featuredUntil } = await setAdminFeatured(repos, admin, "p1", { days: 14 });
  expect(featuredUntil).toBeGreaterThanOrEqual(before + 14 * 86_400_000);
  expect((await repos.docs<Raw>("properties").get("p1"))?.featuredUntil).toBe(featuredUntil);

  expect((await repos.docs<Raw>("properties").get("p1"))?.featuredBy).toBe("team");

  expect(await setAdminFeatured(repos, admin, "p1", { days: 0 })).toEqual({ featuredUntil: null });
  expect(await repos.docs<Raw>("properties").get("p1")).toMatchObject({ featuredUntil: 0, featuredBy: null });
  expect(await audits()).toEqual(expect.arrayContaining(["listing.feature", "listing.unfeature"]));
});

test("featuring never cuts short the time an owner paid for, and only the team's own featuring is ended", async () => {
  const DAY = 86_400_000;
  const paid = Date.now() + 20 * DAY;
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1", status: "active", featuredUntil: new Date(paid) })] });
  const raw = () => repos.docs<Raw>("properties").get("p1");

  // Seven days from now would end 13 days before the owner's own time does.
  await expect(setAdminFeatured(repos, admin, "p1", { days: 7 })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("already featured until") });
  await expect(setAdminFeatured(repos, admin, "p1", { days: 0 })).rejects.toThrow("This listing's featured time was bought by the owner");
  expect((await raw())?.featuredUntil ?? paid).toBe(paid);
  expect(await audits()).toEqual([]);

  // Longer is fine, and ending the team's part gives the owner's own time back.
  const { featuredUntil } = await setAdminFeatured(repos, admin, "p1", { days: 30 });
  expect(featuredUntil).toBeGreaterThan(paid);
  expect(await raw()).toMatchObject({ featuredUntil, featuredBy: "team" });
  expect(await setAdminFeatured(repos, admin, "p1", { days: 0 })).toEqual({ featuredUntil: paid });
  expect(await raw()).toMatchObject({ featuredUntil: paid, featuredBy: null });
  await expect(setAdminFeatured(repos, admin, "p1", { days: 0 })).rejects.toThrow("bought by the owner");
});

test("a team mark left on a listing doesn't let the team end a purchase the owner made later", async () => {
  const DAY = 86_400_000;
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1", status: "active" })] });
  await setAdminFeatured(repos, admin, "p1", { days: 7 });
  // The owner then buys 30 days: the Worker writes the time and knows nothing of the mark.
  const bought = Date.now() + 30 * DAY;
  await repos.docs<Raw>("properties").merge("p1", { featuredUntil: bought });
  await expect(setAdminFeatured(repos, admin, "p1", { days: 0 })).rejects.toThrow("bought by the owner");
  expect(await repos.docs<Raw>("properties").get("p1")).toMatchObject({ featuredUntil: bought });
});

test("the legal pages keep the app's wording; a super admin fills their blanks", async () => {
  await repos.docs<Raw>("userMeta").set("u10", { admin: true });
  const added = makeAuth("u10");
  expect(JSON.stringify(await getPage(repos, "terms"))).not.toContain("operated by");
  const start = await getSiteContent(repos, added);
  expect(start.legal.canEdit).toBe(false);
  expect(start.legal.items.find((i) => i.key === "supportPhone")).toMatchObject({ value: "", fixed: false, example: LEGAL.supportPhone });
  // Written in code, so it is shown there and not edited.
  expect(start.legal.items.find((i) => i.key === "supportEmail")).toMatchObject({ value: LEGAL.supportEmail, fixed: true });

  await expect(saveLegalDetails(repos, added, { values: { supportPhone: "98765 43210" } })).rejects.toThrow("Only a super admin");
  await expect(saveLegalDetails(repos, admin, { values: { legalName: "[TBD]" } })).rejects.toThrow("square brackets");
  await expect(saveLegalDetails(repos, admin, { values: { deletionReplyDays: "soon" } })).rejects.toThrow("number of days");

  const d = await saveLegalDetails(repos, admin, { values: { supportPhone: "98765 43210", legalName: "Example Stays LLP", unknownKey: "x" } });
  expect(d.legal.items.find((i) => i.key === "legalName")?.value).toBe("Example Stays LLP");
  for (const slug of ["terms", "privacy", "delete-account"]) {
    const text = JSON.stringify(await getPage(repos, slug));
    expect(text).not.toContain(LEGAL.supportPhone);
    expect(text).not.toContain(LEGAL.legalName);
  }
  const terms = JSON.stringify(await getPage(repos, "terms"));
  expect(terms).toContain("Example Stays LLP");
  expect(terms).not.toContain(LEGAL.address); // still missing: left out
  expect((await getPage(repos, "terms"))!.sections.length).toBeGreaterThan(5);

  // An emptied value is left out again.
  await saveLegalDetails(repos, admin, { values: { supportPhone: "98765 43210" } });
  expect(JSON.stringify(await getPage(repos, "terms"))).not.toContain("operated by");
});

test("the team sees visit requests newest first; a super admin removes one with a reason", async () => {
  await repos.docs<Raw>("users").set("o1", { name: "Owner One" });
  const visit = (id: string, propertyId: string, createdAt: number, over: Record<string, unknown> = {}) =>
    repos.docs<Raw>("visits").set(id, { propertyId, ownerId: "o1", seekerUid: "s1", seekerName: "Asha", seekerPhone: "9876543210", propertyName: "Sunrise PG", date: 1_800_000_000_000, slot: "10-12", note: "", status: "REQUESTED", createdAt, updatedAt: createdAt, lastBy: "SEEKER", ...over });
  await visit("p1_s1", "p1", 1000);
  await visit("p2_s1", "p2", 2000, { status: "ACCEPTED", lastBy: "OWNER", ownerId: "o2" });
  await repos.docs<Raw>("userMeta").set("u11", { admin: true });
  const added = makeAuth("u11");

  await expect(listAdminVisits(repos, stranger, {})).rejects.toThrow("Admin access required.");
  const all = await listAdminVisits(repos, added, {});
  expect(all.items.map((v) => v.id)).toEqual(["p2_s1", "p1_s1"]);
  expect(all.items[1]).toMatchObject({ ownerName: "Owner One", seekerName: "Asha", status: "REQUESTED", lastBy: "seeker", slot: "10-12" });
  expect(all.items[0]).toMatchObject({ ownerName: null, lastBy: "owner" });
  expect((await listAdminVisits(repos, added, { propertyId: "p1" })).items.map((v) => v.id)).toEqual(["p1_s1"]);
  expect((await listAdminVisits(repos, added, { ownerId: "o2" })).items.map((v) => v.id)).toEqual(["p2_s1"]);

  await expect(deleteAdminVisit(repos, added, "p1_s1", { reason: "test" })).rejects.toThrow("Only a super admin");
  await expect(deleteAdminVisit(repos, admin, "p1_s1", {})).rejects.toThrow("Say why");
  await deleteAdminVisit(repos, admin, "p1_s1", { reason: "test booking" });
  expect((await listAdminVisits(repos, admin, {})).items.map((v) => v.id)).toEqual(["p2_s1"]);
  expect(await audits()).toEqual(["visit.delete"]);
});
