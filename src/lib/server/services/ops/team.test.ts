import { beforeEach, expect, test } from "vitest";
import { makeAuth } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { decideOwnerRequest, listOwnerRequests } from "./owner-requests";
import { searchUsers, setTrialEnd, setUserRole, userDetail } from "./people";
import { planActiveUntil } from "@/lib/domain/plans";
import { activatePlan, listPlanRequests, planContext } from "./plans";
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

test("stop keeps someone from asking: role blocked, marked stopped, shown as a seeker, not an owner", async () => {
  await expect(decideOwnerRequest(repos, admin, "p1", { decision: "stop", reason: "" })).rejects.toThrow("reason");
  const before = await users().get("p1");
  await decideOwnerRequest(repos, admin, "p1", { decision: "stop", reason: "Fake documents, three times" });
  // Only the role changes on the user: the request and the notice stay as they were.
  expect(await users().get("p1")).toEqual({ ...before, role: "blocked" });
  expect(await repos.docs<Raw>("userMeta").get("p1")).toMatchObject({ requestsStopped: true, requestsStoppedReason: "Fake documents, three times" });
  expect(await audits()).toContain("owner_request.stop");
  const d = await userDetail(repos, admin, "p1");
  expect(d.user).toMatchObject({ access: "seeker", requestsStopped: true, role: "blocked" });
  // Never unblocked into an owner from their page; letting them ask again is the only way back.
  await expect(setUserRole(repos, admin, "p1", { role: "owner" })).rejects.toThrow("stopped from asking");
  await expect(decideOwnerRequest(repos, admin, "p1", { decision: "stop", reason: "again" })).rejects.toThrow("Only someone waiting");
});

test("someone turned down can be stopped too, and let ask again", async () => {
  await decideOwnerRequest(repos, admin, "p1", { decision: "reject", reason: "Blurry photo" });
  await decideOwnerRequest(repos, admin, "p1", { decision: "stop", reason: "Keeps sending the same photo" });
  await decideOwnerRequest(repos, admin, "p1", { decision: "allow" });
  expect(await users().get("p1")).toMatchObject({ role: "rejected", rejectReason: "Blurry photo" });
  expect(await repos.docs<Raw>("userMeta").get("p1")).toMatchObject({ requestsStopped: false, requestsStoppedReason: null });
  expect((await userDetail(repos, admin, "p1")).user).toMatchObject({ access: "seeker", requestsStopped: false });
  await expect(decideOwnerRequest(repos, admin, "p1", { decision: "allow" })).rejects.toThrow("wasn't stopped");
});

test("allow never unblocks a blocked owner, and stop never touches an owner or a seeker", async () => {
  await setUserRole(repos, admin, "o1", { role: "blocked" });
  await expect(decideOwnerRequest(repos, admin, "o1", { decision: "allow" })).rejects.toThrow("wasn't stopped");
  expect((await users().get("o1"))?.role).toBe("blocked");
  await expect(decideOwnerRequest(repos, admin, "s1", { decision: "stop", reason: "x" })).rejects.toThrow("Only someone waiting");
  await expect(decideOwnerRequest(repos, admin, "p1", { decision: "ban" })).rejects.toThrow("Choose approve, reject, stop or allow.");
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

test("a caretaker's page lists the buildings they look after, each owner, and paused ones; never their own", async () => {
  const t = Date.now();
  await put("users", { c1: { name: "Chitra", email: "chitra@example.com" } });
  await put("buildings", {
    b1: { ownerId: "o1", name: "Sunrise PG", teamUntil: t + DAY, members: { o1: "owner", c1: "caretaker" } },
    b2: { ownerId: "p1", name: "Hill Flat", teamUntil: t - DAY, members: { p1: "owner", c1: "caretaker" } },
    b3: { ownerId: "c1", name: "Own Place", members: { c1: "caretaker" } },
    // Removed: only the name is left behind.
    b4: { ownerId: "o1", name: "Old Place", memberNames: { c1: "Chitra" } },
  });
  const d = await userDetail(repos, admin, "c1", { now: t });
  expect(d.user).toMatchObject({ access: "caretaker", caretakerPaused: false, alsoTenant: false, alsoCaretaker: false });
  expect(d.caretakerOf).toEqual([
    { buildingId: "b2", name: "Hill Flat", ownerId: "p1", ownerName: "Asha", teamUntil: t - DAY },
    { buildingId: "b1", name: "Sunrise PG", ownerId: "o1", ownerName: "Meena", teamUntil: t + DAY },
  ]);
  expect((await searchUsers(repos, admin, "chitra@example.com")).items[0]).toMatchObject({ id: "c1", access: "caretaker" });
  expect((await userDetail(repos, admin, "o1")).caretakerOf).toEqual([]);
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

test("only an owner can be blocked: seekers and people with an owner request can't", async () => {
  for (const uid of ["s1", "p1", "boss"]) {
    const before = await users().get(uid);
    await expect(setUserRole(repos, admin, uid, { role: "blocked" })).rejects.toThrow("Only an owner can be blocked.");
    expect(await users().get(uid)).toEqual(before);
  }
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
  expect(u?.plan).toEqual({ tier: "MULTI", activeUntil: r.activeUntil, amount: 1998, utr: "ABC123", paidOn, months: 2, activatedAt: expect.any(Number) });
  expect(u).toMatchObject({ name: "Meena", role: "owner" });
  // The Worker tells the owner and refreshes caretakers again even when the end date didn't move.
  expect(u?.planNotified).toBeUndefined();
  expect(await repos.docs<Raw>("planRequests").get("o1")).not.toBeNull();
  const pays = await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] });
  expect(pays).toHaveLength(1);
  expect(pays[0]).toMatchObject({ uid: "o1", tier: "MULTI", months: 2, amount: 1998, utr: "ABC123", activeUntil: r.activeUntil, by: "a1", at: (u?.plan as Raw).activatedAt });
  expect(await audits()).toContain("plan.activate");
});

test("activate by plan: the plan's access becomes the tier, and the plan is kept with the payment", async () => {
  await repos.docs("config").delete("plans");
  const r = await activatePlan(repos, admin, "o1", { planId: "pro", months: 1, amount: 999, paidOn: Date.now() });
  const u = await users().get("o1");
  expect(u?.plan).toMatchObject({ tier: "MULTI", planId: "pro", planName: "Pro", activeUntil: r.activeUntil });
  const pays = await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] });
  expect(pays.at(-1)).toMatchObject({ tier: "MULTI", planId: "pro", planName: "Pro" });
  await expect(activatePlan(repos, admin, "o1", { planId: "free", months: 1, amount: 0, paidOn: 1 })).rejects.toMatchObject({ code: "invalid_input" });
  await expect(activatePlan(repos, admin, "o1", { planId: "gone", months: 1, amount: 0, paidOn: 1 })).rejects.toMatchObject({ code: "invalid_input" });
});

test("activate checks its input", async () => {
  await expect(activatePlan(repos, admin, "o1", { tier: "GOLD", months: 1, amount: 1, paidOn: 1 })).rejects.toThrow();
  await expect(activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 0, amount: 1, paidOn: 1 })).rejects.toThrow();
  await expect(activatePlan(repos, admin, "nobody", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 })).rejects.toThrow("not found");
});

test("paid months start when the free premium ends, and a renewal goes on top", async () => {
  const trialEnd = (await users().get("o1"))!.trialEndsAt as number; // 30 days from now; Premium runs for 10
  const first = await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 });
  expect(first.activeUntil).toBe(planActiveUntil({ current: null, tier: "PREMIUM", months: 1, now: trialEnd, trialEnd }));
  expect(first.activeUntil).toBeGreaterThan(trialEnd + 27 * DAY);
  const again = await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 2, amount: 998, paidOn: 1 });
  expect(again.activeUntil).toBe(planActiveUntil({ current: { tier: "PREMIUM", activeUntil: first.activeUntil }, tier: "PREMIUM", months: 2, now: Date.now(), trialEnd }));
  expect(again.activeUntil).toBeGreaterThan(first.activeUntil + 58 * DAY);
});

test("once the free premium is over, a new plan runs from today", async () => {
  await users().merge("o1", { trialEndsAt: Date.now() - DAY, plan: null });
  const r = await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 });
  expect(r.activeUntil).toBeGreaterThan(Date.now() + 27 * DAY);
  expect(r.activeUntil).toBeLessThan(Date.now() + 32 * DAY);
});

test("only a verified owner can be given a plan", async () => {
  for (const uid of ["s1", "p1"]) await expect(activatePlan(repos, admin, uid, { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 })).rejects.toThrow("verified owner");
  await setUserRole(repos, admin, "o1", { role: "blocked" });
  await expect(activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 })).rejects.toThrow("verified owner");
  expect((await users().get("s1"))?.plan).toBeUndefined();
  expect(await repos.docs<Raw>("planPayments").query({})).toHaveLength(0);
});

test("the same activation twice in a row is refused, unless it is another payment", async () => {
  const body = { tier: "MULTI", months: 1, amount: 999, utr: "U1", paidOn: 1 };
  const first = await activatePlan(repos, admin, "o1", body);
  await expect(activatePlan(repos, admin, "o1", body)).rejects.toThrow("a moment ago");
  await expect(activatePlan(repos, makeAuth("boss"), "o1", body)).rejects.toThrow("a moment ago");
  expect((await users().get("o1"))?.plan).toMatchObject({ activeUntil: first.activeUntil });
  expect(await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] })).toHaveLength(1);

  // Another payment says which plan it adds to; without that it is refused.
  await expect(activatePlan(repos, admin, "o1", { ...body, renewal: true })).rejects.toThrow("Reload");
  const seenActivatedAt = ((await users().get("o1"))!.plan as Raw).activatedAt as number;
  const more = await activatePlan(repos, admin, "o1", { ...body, renewal: true, seenUntil: first.activeUntil, seenActivatedAt });
  expect(more.activeUntil).toBeGreaterThan(first.activeUntil + 27 * DAY);
  // The same "another payment" sent twice (a double click, a second admin) counts once.
  await expect(activatePlan(repos, admin, "o1", { ...body, renewal: true, seenUntil: first.activeUntil, seenActivatedAt })).rejects.toThrow("changed while the form was open");
  expect(await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] })).toHaveLength(2);
  // Other months, or the other plan, are a different activation.
  await expect(activatePlan(repos, admin, "o1", { ...body, months: 3 })).resolves.toMatchObject({ ok: true });
});

test("a refused repeat saves the payment record if the first try didn't get to", async () => {
  const body = { tier: "MULTI", months: 1, amount: 999, utr: "U1", paidOn: 5 };
  const first = await activatePlan(repos, admin, "o1", body);
  const [saved] = await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] });
  await repos.docs<Raw>("planPayments").delete(saved.id);
  await expect(activatePlan(repos, admin, "o1", body)).rejects.toThrow("a moment ago");
  const pays = await repos.docs<Raw>("planPayments").query({ where: [["uid", "==", "o1"]] });
  expect(pays).toHaveLength(1);
  expect(pays[0]).toMatchObject({ id: saved.id, tier: "MULTI", months: 1, amount: 999, utr: "U1", paidOn: 5, activeUntil: first.activeUntil });
});

test("a form that showed an older plan is refused", async () => {
  const seen = ((await users().get("o1"))!.plan as Raw).activeUntil as number;
  await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1, seenUntil: seen });
  await expect(activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 2, amount: 998, paidOn: 1, seenUntil: seen })).rejects.toThrow("changed while the form was open");
  await expect(activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 2, amount: 998, paidOn: 1, seenUntil: 0 })).rejects.toThrow("changed while the form was open");
});

test("a switch of plan that keeps the end date still counts as a change", async () => {
  const before = (await users().get("o1"))!.plan as Raw;
  const seen = { seenUntil: before.activeUntil as number, seenActivatedAt: 0 };
  const premium = await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1, ...seen });
  const multi = await activatePlan(repos, admin, "o1", { tier: "MULTI", months: 1, amount: 999, paidOn: 1, seenUntil: premium.activeUntil, seenActivatedAt: ((await users().get("o1"))!.plan as Raw).activatedAt as number });
  // A form still showing the Premium activation can't replace the Pro one unseen, even with the same end.
  await expect(activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1, seenUntil: multi.activeUntil, seenActivatedAt: 0 })).rejects.toThrow("changed while the form was open");
});

test("the form reads the owner's role, free premium end and plan before anyone confirms", async () => {
  await expect(planContext(repos, stranger, "o1")).rejects.toThrow("Admin access required.");
  const u = (await users().get("o1"))!;
  expect(await planContext(repos, admin, "o1")).toEqual({ role: "owner", owner: true, trialEndsAt: u.trialEndsAt, plan: { tier: "PREMIUM", activeUntil: (u.plan as Raw).activeUntil }, activatedAt: null });
  expect(await planContext(repos, admin, "s1")).toMatchObject({ role: null, owner: false, trialEndsAt: null, plan: null });
});

test("an activated request says so until the Worker clears it", async () => {
  const state = async () => (await listPlanRequests(repos, admin)).items[0];
  expect(await state()).toMatchObject({ state: "waiting", activatedAt: null, trialEndsAt: expect.any(Number) });
  // Premium doesn't cover the Pro they asked for.
  await activatePlan(repos, admin, "o1", { tier: "PREMIUM", months: 1, amount: 499, paidOn: 1 });
  expect((await state()).state).toBe("waiting");
  await activatePlan(repos, admin, "o1", { tier: "MULTI", months: 1, amount: 999, paidOn: 1 });
  expect(await state()).toMatchObject({ state: "clearing", activatedAt: expect.any(Number), current: { tier: "MULTI" } });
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
