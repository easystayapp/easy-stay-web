import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { decideOwnerRequest, listOwnerRequests } from "./owner-requests";
import { searchUsers, setTrialEnd, setUserRole, userDetail } from "./people";
import { activatePlan, listPlanRequests } from "./plans";
import { closeReports, listOpenReports } from "./reports";
import { listingCities, searchListings, setListingBlock } from "./admin-listings";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
const DAY = 86_400_000;
let repos: Repositories;
const users = () => repos.docs<Raw>("users");
const props = () => repos.docs<Raw>("properties");
const put = (path: string, rows: Record<string, Record<string, unknown>>) =>
  Promise.all(Object.entries(rows).map(([id, d]) => repos.docs<Raw>(path).set(id, d)));
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).map((a) => a.action);

beforeEach(async () => {
  repos = createMemoryRepositories();
  const t = Date.now();
  await put("users", {
    p1: { name: "Asha", email: "asha@example.com", phone: "+91 98765 43210", role: "pending", ownerRequestedAt: t - DAY, approvalNotice: "waiting",
          ownerRequest: { name: "Asha Rao", phone: "+919876543210", address: "12 MG Road", latitude: 17.4, longitude: 78.4, mapLink: "https://maps.example/x" } },
    p2: { name: "Ravi", role: "pending", ownerRequestedAt: t - 2 * DAY, ownerRequest: { name: "Ravi K", phone: "+919000000001", address: "", mapLink: "" } },
    o1: { name: "Meena", email: "meena@example.com", role: "owner", trialEndsAt: t + 30 * DAY, plan: { tier: "PREMIUM", activeUntil: t + 10 * DAY }, planNotified: "x" },
    s1: { name: "Sam" },
    boss: { name: "Boss", superAdmin: true },
  });
  await put("properties", {
    l1: { name: "Sunrise PG", ownerId: "o1", city: "Pune", locality: "Baner", status: "ACTIVE", rent: 7000, publishedAt: t - DAY, adminBlockNotified: true },
    l2: { name: "Lake View", ownerId: "o1", city: "Pune", locality: "Wakad", status: "PAUSED", rent: 9000, publishedAt: t - 5 * DAY, adminBlocked: true, adminBlockReason: "Fake photos" },
    l3: { name: "Hill Flat", ownerId: "p1", city: "Hyderabad", locality: "Madhapur", status: "ACTIVE", rent: 15000, publishedAt: t - 3 * DAY },
  });
  await put("planRequests", { o1: { uid: "o1", tier: "MULTI", name: "Meena", phone: "+919111111111", createdAt: t - 3 * DAY, before: t + 10 * DAY } });
  await put("reports", {
    l1_s1: { propertyId: "l1", ownerId: "o1", reporterUid: "s1", reason: "FAKE", text: "Photos are of another building", createdAt: t - DAY, status: "OPEN" },
    l1_s2: { propertyId: "l1", ownerId: "o1", reporterUid: "s2", reason: "SCAM", text: "Asked for advance", createdAt: t - 2 * DAY, status: "OPEN" },
    l3_s1: { propertyId: "l3", ownerId: "p1", reporterUid: "s1", reason: "OTHER", text: "", createdAt: t - 5 * DAY, status: "OPEN" },
    l2_s1: { propertyId: "l2", ownerId: "o1", reporterUid: "s1", reason: "FAKE", text: "old", createdAt: t - 9 * DAY, status: "DONE" },
  });
});

/* ---------------------------------------------------------------- access */

test("every team action refuses someone who isn't an admin", async () => {
  await expect(listOwnerRequests(repos, stranger)).rejects.toThrow("Admin access required.");
  await expect(listPlanRequests(repos, stranger)).rejects.toThrow("Admin access required.");
  await expect(listOpenReports(repos, stranger)).rejects.toThrow("Admin access required.");
  await expect(searchUsers(repos, stranger, "asha@example.com")).rejects.toThrow("Admin access required.");
  await expect(searchListings(repos, stranger, {})).rejects.toThrow("Admin access required.");
  await expect(setListingBlock(repos, stranger, "l1", { blocked: true, reason: "x" })).rejects.toThrow("Admin access required.");
});

test("users.superAdmin == true is enough, as the admin guide defines it", async () => {
  await expect(listOwnerRequests(repos, makeAuth("boss"))).resolves.toBeDefined();
});

/* --------------------------------------------------------- owner requests */

test("owner requests list pending people, newest request first, with what they typed", async () => {
  const { items } = await listOwnerRequests(repos, admin);
  expect(items.map((i) => i.uid)).toEqual(["p1", "p2"]);
  expect(items[0]).toMatchObject({ name: "Asha Rao", phone: "+919876543210", address: "12 MG Road", mapLink: "https://maps.example/x", email: "asha@example.com" });
});

test("approve sets role to owner and nothing else", async () => {
  const before = await users().get("p1");
  await decideOwnerRequest(repos, admin, "p1", { decision: "approve" });
  const after = await users().get("p1");
  expect(after).toEqual({ ...before, role: "owner" });
  expect(await audits()).toContain("owner_request.approve");
});

test("reject sets role rejected with the reason, and leaves approvalNotice alone", async () => {
  await expect(decideOwnerRequest(repos, admin, "p1", { decision: "reject", reason: " " })).rejects.toThrow("reason");
  await decideOwnerRequest(repos, admin, "p1", { decision: "reject", reason: "We couldn't confirm you own this property" });
  expect(await users().get("p1")).toMatchObject({ role: "rejected", rejectReason: "We couldn't confirm you own this property", approvalNotice: "waiting" });
});

test("a request someone already handled can't be decided twice", async () => {
  await decideOwnerRequest(repos, admin, "p1", { decision: "approve" });
  await expect(decideOwnerRequest(repos, admin, "p1", { decision: "reject", reason: "late" })).rejects.toThrow("no longer waiting");
});

/* ------------------------------------------------------------------ users */

test("find people by email (any case), phone in any format, name or id", async () => {
  const ids = async (q: string) => (await searchUsers(repos, admin, q)).items.map((u) => u.id);
  expect(await ids("Meena@Example.com")).toEqual(["o1"]);
  expect(await ids("98765 43210")).toEqual(["p1"]);
  expect(await ids("Sam")).toEqual(["s1"]);
  expect(await ids("o1")).toEqual(["o1"]);
  expect(await ids("nobody")).toEqual([]);
});

test("a user's page shows role, free premium, plan, listings and payment history", async () => {
  await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, utr: "UTR1", paidOn: Date.now() });
  const d = await userDetail(repos, admin, "o1");
  expect(d.user).toMatchObject({ id: "o1", role: "owner", plan: { tier: "PREMIUM" } });
  expect(d.listings.map((l) => l.id)).toEqual(["l1", "l2"]);
  expect(d.listings[1]).toMatchObject({ adminBlocked: true, adminBlockReason: "Fake photos" });
  expect(d.payments).toHaveLength(1);
  expect(d.planRequest).toMatchObject({ tier: "MULTI" });
});

test("block sets role blocked; unblock returns them to owner or pending only", async () => {
  await setUserRole(repos, admin, "o1", { role: "blocked" });
  expect((await users().get("o1"))?.role).toBe("blocked");
  await expect(setUserRole(repos, admin, "o1", { role: "admin" })).rejects.toThrow();
  await setUserRole(repos, admin, "o1", { role: "pending" });
  expect((await users().get("o1"))?.role).toBe("pending");
  await expect(setUserRole(repos, admin, "a1", { role: "blocked" })).rejects.toThrow("yourself");
  expect(await audits()).toEqual(expect.arrayContaining(["user.block", "user.unblock"]));
});

test("free premium end can be changed, and nothing else on the user moves", async () => {
  const before = await users().get("o1");
  await setTrialEnd(repos, admin, "o1", { trialEndsAt: 1_900_000_000_000 });
  expect(await users().get("o1")).toEqual({ ...before, trialEndsAt: 1_900_000_000_000 });
});

/* ------------------------------------------------------------------ plans */

test("plan requests list oldest first with the owner's current plan", async () => {
  const { items } = await listPlanRequests(repos, admin);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ uid: "o1", tier: "MULTI", name: "Meena", current: { tier: "PREMIUM" } });
});

test("activate writes users.plan and a payment record, and leaves the request for the Worker", async () => {
  const paidOn = Date.now();
  const r = await activatePlan(repos, admin, "o1", { tier: "MULTI", months: 2, amount: 1998, utr: "ABC123", paidOn });
  const u = await users().get("o1");
  expect(u?.plan).toEqual({ tier: "MULTI", activeUntil: r.activeUntil, amount: 1998, utr: "ABC123", paidOn });
  expect(u?.planNotified).toBe("x");
  expect(await repos.docs<Raw>("planRequests").get("o1")).not.toBeNull();
  const pays = await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] });
  expect(pays[0]).toMatchObject({ uid: "o1", tier: "MULTI", months: 2, amount: 1998, utr: "ABC123", activeUntil: r.activeUntil, by: "a1" });
  expect(await audits()).toContain("plan.activate");
});

test("activate checks its input", async () => {
  await expect(activatePlan(repos, admin, "o1", { tier: "GOLD", months: 1, amount: 1, paidOn: 1 })).rejects.toThrow();
  await expect(activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 0, amount: 1, paidOn: 1 })).rejects.toThrow();
  await expect(activatePlan(repos, admin, "nobody", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 })).rejects.toThrow("not found");
});

/* ---------------------------------------------------------------- reports */

test("open reports are grouped by listing, most recent first, without the reporter", async () => {
  const { items } = await listOpenReports(repos, admin);
  expect(items.map((g) => [g.propertyId, g.count])).toEqual([["l1", 2], ["l3", 1]]);
  expect(items[0].listing).toMatchObject({ name: "Sunrise PG", city: "Pune", ownerId: "o1" });
  expect(JSON.stringify(items)).not.toContain("reporterUid");
});

test("closing marks every open report on the listing DONE with who and when", async () => {
  await closeReports(repos, admin, "l1", { note: "Owner fixed the photos" });
  const r = await repos.docs<Raw>("reports").get("l1_s1");
  expect(r).toMatchObject({ status: "DONE", handledBy: "a1", note: "Owner fixed the photos" });
  expect(typeof r?.handledAt).toBe("number");
  expect((await listOpenReports(repos, admin)).items.map((g) => g.propertyId)).toEqual(["l3"]);
});

test("owner request map links other than http(s) are dropped", async () => {
  await put("users", {
    p3: { name: "Eve", role: "pending", ownerRequestedAt: Date.now(), ownerRequest: { name: "Eve", mapLink: "javascript:alert(document.cookie)" } },
    p4: { name: "Joy", role: "pending", ownerRequestedAt: Date.now(), ownerRequest: { name: "Joy", mapLink: " JaVaScRiPt:alert(1)" } },
  });
  const links = Object.fromEntries((await listOwnerRequests(repos, admin)).items.map((r) => [r.uid, r.mapLink]));
  expect(links.p1).toBe("https://maps.example/x");
  expect(links.p2).toBeNull();
  expect(links.p3).toBeNull();
  expect(links.p4).toBeNull();
});

/* --------------------------------------------------------------- listings */

test("search listings by city, owner, status or blocked", async () => {
  const ids = async (f: Record<string, string>) => (await searchListings(repos, admin, f)).items.map((l) => l.id);
  expect(await ids({ city: "Pune" })).toEqual(["l1", "l2"]);
  expect(await ids({ owner: "p1" })).toEqual(["l3"]);
  expect(await ids({ blocked: "1" })).toEqual(["l2"]);
  expect(await ids({ status: "ACTIVE" })).toEqual(["l1", "l3"]);
});

test("city filter lists every catalog city, inactive ones too, in catalog order", async () => {
  const city = (id: string, name: string, label: string, order: number, active: boolean) =>
    repos.content.upsertCity({ id, name, label, state: "", localities: [], popular: [], order, active });
  await city("zz-late", "Zed Town", "Zed", 999, false);
  await city("aa-first", "Alpha Town", "Alpha", -1, true);
  await expect(listingCities(repos, stranger)).rejects.toThrow("Admin access required.");
  const items = (await listingCities(repos, admin)).items;
  expect(items[0]).toEqual({ name: "Alpha Town", label: "Alpha" });
  expect(items.at(-1)).toEqual({ name: "Zed Town", label: "Zed" });
});

test("block writes adminBlocked and the reason only; unblock clears the flag", async () => {
  const before = await props().get("l1");
  await expect(setListingBlock(repos, admin, "l1", { blocked: true, reason: "" })).rejects.toThrow("reason");
  await setListingBlock(repos, admin, "l1", { blocked: true, reason: "Photos are of another building" });
  expect(await props().get("l1")).toEqual({ ...before, adminBlocked: true, adminBlockReason: "Photos are of another building" });
  await setListingBlock(repos, admin, "l1", { blocked: false });
  expect(await props().get("l1")).toMatchObject({ adminBlocked: false, status: "ACTIVE", adminBlockNotified: true });
  expect(await audits()).toEqual(expect.arrayContaining(["listing.block", "listing.unblock"]));
});

test("owner requests carry the account photo, but only an https one", async () => {
  await users().merge("p1", { photoUrl: "https://lh3.googleusercontent.com/a/asha" });
  await users().merge("p2", { photoUrl: "javascript:alert(1)" });
  const photos = Object.fromEntries((await listOwnerRequests(repos, admin)).items.map((r) => [r.uid, r.photoUrl]));
  expect(photos).toEqual({ p1: "https://lh3.googleusercontent.com/a/asha", p2: null });
});

test("listing rows carry the first photo as the site shows it, but never a script link", async () => {
  await props().merge("l1", { photoUrls: ["https://pub.example.r2.dev/listings/a.jpg", "https://example.com/b.jpg"] });
  await props().merge("l2", { photoUrls: ["javascript:alert(1)"] });
  await props().merge("l3", { photoUrls: ["/demo/hill-flat.jpg"] });
  let photos = Object.fromEntries((await searchListings(repos, admin, {})).items.map((l) => [l.id, l.photo]));
  expect(photos).toEqual({ l1: "https://pub.example.r2.dev/listings/a.jpg", l2: null, l3: "/demo/hill-flat.jpg" });

  await props().merge("l1", { photoUrls: ["http://localhost:8787/files/listings/a.jpg"] });
  await props().merge("l3", { photoUrls: ["//evil.example/x.jpg"] });
  photos = Object.fromEntries((await searchListings(repos, admin, {})).items.map((l) => [l.id, l.photo]));
  expect(photos).toMatchObject({ l1: "http://localhost:8787/files/listings/a.jpg", l3: null });
});

test("the newest listings can be asked for a few at a time, newest first", async () => {
  expect((await searchListings(repos, admin, { limit: "2" })).items.map((l) => l.id)).toEqual(["l1", "l3"]);
  expect((await searchListings(repos, admin, { limit: "0" })).items).toHaveLength(1);
  expect((await searchListings(repos, admin, { limit: "500" })).items).toHaveLength(3);
});
