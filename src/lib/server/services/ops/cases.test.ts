import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { toAppReportReason } from "@/lib/domain/ops";
import { fileCase, listAudit, setBan, startTakedown, updateCase } from "./cases";
import { closeReports } from "./reports";

type ReportDoc = Record<string, unknown> & { id: string; text: string; createdAt: unknown; status: string };

const ownerAuth = makeAuth("o1");
const seekerAuth = makeAuth("s1");
let repos: Repositories;
const fetchMock = vi.fn(async () => new Response("{}"));

beforeEach(() => {
  seed({ users: [makeUser("o1", true), makeUser("s1")], properties: [makeProperty({ id: "p1", ownerId: "o1" })] });
  repos = createMemoryRepositories();
  process.env.EASYSTAY_WORKER_URL = "https://worker.test";
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  process.env.EASYSTAY_WORKER_URL = "off";
  vi.unstubAllGlobals();
});

const report = (auth = seekerAuth, reason = "unsafe", details: string = "No fire exit") =>
  fileCase(repos, auth, { kind: "report", targetType: "property", targetId: "p1", reason, details });

test("report writes the app's reports doc and sends the event", async () => {
  await report();
  const doc = await repos.docs<ReportDoc>("reports").get("p1_s1");
  expect(doc).toMatchObject({ propertyId: "p1", ownerId: "o1", reporterUid: "s1", reason: "OTHER", text: "Unsafe place or person: No fire exit", status: "OPEN" });
  expect(Object.keys(doc!).filter((k) => k !== "id").sort()).toEqual(["createdAt", "ownerId", "propertyId", "reason", "reporterUid", "status", "text"]);
  expect(typeof doc!.createdAt).toBe("number");
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  const [url, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
  expect(url).toBe("https://worker.test/events");
  expect(JSON.parse(init.body as string)).toEqual({ type: "report", id: "p1_s1" });
});

test("the admin queue still gets its case", async () => {
  await report();
  expect(await repos.docs("cases").get("p1_s1")).toMatchObject({ kind: "report", targetId: "p1" });
});

test("reporting again replaces the doc and reopens it", async () => {
  await report();
  await repos.docs("reports").merge("p1_s1", { status: "DONE" });
  await report(seekerAuth, "fake", "");
  expect(await repos.docs("reports").get("p1_s1")).toMatchObject({ reason: "FAKE", status: "OPEN", text: "" });
});

test("owner can't report own listing", async () => {
  await expect(report(ownerAuth, "fake")).rejects.toMatchObject({ code: "forbidden" });
  expect(await repos.docs("reports").get("p1_o1")).toBeNull();
  expect(await repos.docs("cases").get("p1_o1")).toBeNull();
});

test("text is cut to 500 characters", async () => {
  await report(seekerAuth, "scam", "x".repeat(800));
  expect((await repos.docs<ReportDoc>("reports").get("p1_s1"))!.text).toHaveLength(500);
});

test("web reasons map onto the app's four", () => {
  expect(["fake", "wrong_info", "scam", "unavailable", "unsafe", "abusive", "other"].map((r) => toAppReportReason(r as never))).toEqual([
    "FAKE", "WRONG_INFO", "SCAM", "OTHER", "OTHER", "OTHER", "OTHER",
  ]);
});

test("a repeat report reopens a closed case with the new reason and details", async () => {
  await report(seekerAuth, "fake", "Photos are stock images");
  await repos.docs("cases").merge("p1_s1", { status: "resolved", resolvedAt: Date.now(), resolution: "Checked" });
  const again = await report(seekerAuth, "scam", "Asked for a token advance");
  expect(again.duplicate).toBe(false);
  expect(await repos.docs("cases").get("p1_s1")).toMatchObject({
    status: "open", reason: "scam", details: "Asked for a token advance", resolvedAt: null, resolution: null,
  });
});

test("reporting again while the case is still open says so, and keeps the newest details", async () => {
  await report(seekerAuth, "fake", "first");
  const again = await report(seekerAuth, "fake", "second");
  expect(again.duplicate).toBe(true);
  expect(await repos.docs("cases").get("p1_s1")).toMatchObject({ status: "open", details: "second" });
});

test("a reason the app doesn't have keeps its label in the text, within 500 characters", async () => {
  await report(seekerAuth, "abusive", "");
  expect((await repos.docs<ReportDoc>("reports").get("p1_s1"))!.text).toBe("Abusive or harassing behaviour");
  await report(seekerAuth, "unavailable", "y".repeat(800));
  const text = (await repos.docs<ReportDoc>("reports").get("p1_s1"))!.text;
  expect(text).toHaveLength(500);
  expect(text.startsWith("Already rented / not available: ")).toBe(true);
});


/* -------------------------------------------------------------------- ban */

type Row = { id: string } & Record<string, unknown>;
const root = { ...makeAuth("root"), admin: true };

test("a super admin is never banned, an added admin only by a super admin, and an unknown account not at all", async () => {
  await repos.docs<Row>("users").set("sup1", { name: "Sup", superAdmin: true });
  await repos.docs<Row>("users").set("adm1", { name: "Added" });
  await repos.docs<Row>("users").set("adm2", { name: "Other added" });
  await repos.docs<Row>("userMeta").set("adm1", { admin: true });
  await repos.docs<Row>("userMeta").set("adm2", { admin: true });
  const added = makeAuth("adm2");

  for (const who of [added, root]) await expect(setBan(repos, who, "sup1", { banned: true, reason: "x" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(setBan(repos, added, "adm1", { banned: true, reason: "x" })).rejects.toThrow("Only a super admin");
  expect((await repos.docs<Row>("userMeta").get("adm1"))!.banned).toBeUndefined();
  expect(await repos.docs<Row>("userMeta").get("sup1")).toBeNull();

  await expect(setBan(repos, root, "nobody9", { banned: true, reason: "x" })).rejects.toMatchObject({ code: "not_found" });
  expect(await repos.docs<Row>("userMeta").get("nobody9")).toBeNull();

  await setBan(repos, root, "adm1", { banned: true, reason: "Misuse" });
  expect(await repos.docs<Row>("userMeta").get("adm1")).toMatchObject({ banned: true, bannedReason: "Misuse" });
});

test("a ban's audit entry says what the account was before", async () => {
  await setBan(repos, root, "s1", { banned: true, reason: "Spam" });
  await setBan(repos, root, "s1", { banned: false });
  const log = await repos.docs<Row>("auditLog").query({ limit: 10 });
  expect(log.find((a) => a.action === "user.ban")).toMatchObject({ before: false, after: true });
  expect(log.find((a) => a.action === "user.unban")).toMatchObject({ before: true, after: false });
});

/* ------------------------------------------------------ twins and takedowns */

test("resolving a report's case closes the app's report too, and closing a listing's reports closes their cases", async () => {
  await report();
  await updateCase(repos, root, "p1_s1", { action: "resolve", resolution: "Checked with the owner" });
  expect(await repos.docs<Row>("reports").get("p1_s1")).toMatchObject({ status: "DONE", handledBy: "root", note: "Checked with the owner" });

  await report(makeAuth("s2"), "scam", "Asked for an advance");
  // A report made in the app has no case: closing must not invent one.
  await repos.docs<Row>("reports").set("p1_s3", { propertyId: "p1", ownerId: "o1", reporterUid: "s3", reason: "FAKE", text: "", createdAt: 5, status: "OPEN" });
  expect(await closeReports(repos, root, "p1", { note: "Owner fixed it" })).toMatchObject({ closed: 2 });
  // The reporter reads the case's resolution, so it never carries the team's own note.
  expect(await repos.docs<Row>("cases").get("p1_s2")).toMatchObject({ status: "resolved", resolution: "Reviewed and closed by the EasyStay team.", assigneeId: "root" });
  expect(await repos.docs<Row>("cases").get("p1_s3")).toBeNull();
  // The case closed earlier keeps its own resolution.
  expect(await repos.docs<Row>("cases").get("p1_s1")).toMatchObject({ status: "resolved", resolution: "Checked with the owner" });
});

test("rejecting a report's case closes the app's report as well", async () => {
  await report();
  await updateCase(repos, root, "p1_s1", { action: "reject", resolution: "Not a real problem" });
  expect(await repos.docs<Row>("reports").get("p1_s1")).toMatchObject({ status: "DONE" });
});

test("a listing has one open takedown at a time", async () => {
  const first = await startTakedown(repos, root, { propertyId: "p1", reason: "fake" });
  await expect(startTakedown(repos, root, { propertyId: "p1", reason: "scam" })).rejects.toMatchObject({ code: "conflict" });
  await updateCase(repos, root, first.id, { action: "reject", resolution: "Notice withdrawn" });
  await expect(startTakedown(repos, root, { propertyId: "p1", reason: "scam" })).resolves.toMatchObject({ id: expect.any(String) });
});

test("an id that isn't one of ours never reaches a document path", async () => {
  for (const targetId of ["p1/private/contact", "../users/o1", "a b", "x".repeat(129)]) {
    await expect(fileCase(repos, seekerAuth, { kind: "report", targetType: "user", targetId, reason: "abusive" })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(fileCase(repos, seekerAuth, { kind: "report", targetType: "property", targetId, reason: "fake" })).rejects.toMatchObject({ code: "invalid_input" });
  }
  await expect(startTakedown(repos, root, { propertyId: "p1/x" })).rejects.toMatchObject({ code: "invalid_input" });
  expect(await repos.docs<Row>("cases").query({ limit: 10 })).toEqual([]);
});

test("the audit list names who did each thing, from one read of the people on the page", async () => {
  const admin = { ...makeAuth("a1"), admin: true };
  await repos.docs<ReportDoc>("users").set("a1", { name: "Asha Rao", email: "asha@example.com" } as never);
  await repos.docs<ReportDoc>("users").set("a2", { name: "  ", email: "ravi@example.com" } as never);
  const log = repos.docs<{ id: string } & Record<string, unknown>>("auditLog");
  await log.set("e1", { actorId: "a1", action: "listing.hide", targetType: "property", targetId: "p1", before: null, after: null, note: null, at: 30 });
  await log.set("e2", { actorId: "a2", action: "listing.restore", targetType: "property", targetId: "p1", before: null, after: null, note: null, at: 20 });
  await log.set("e3", { actorId: "gone", action: "user.ban", targetType: "user", targetId: "s1", before: null, after: null, note: null, at: 10 });
  await log.set("e4", { actorId: "a1", action: "user.unban", targetType: "user", targetId: "s1", before: null, after: null, note: null, at: 5 });

  const users = repos.docs("users");
  const real = repos.docs.bind(repos);
  const getMany = vi.spyOn(users, "getMany");
  const counted: Repositories = { ...repos, docs: ((path: string) => (path === "users" ? users : real(path))) as Repositories["docs"] };
  const { items } = await listAudit(counted, admin, {});
  expect(items.map((e) => [e.id, e.actorId, e.actorName])).toEqual([["e1", "a1", "Asha Rao"], ["e2", "a2", "ravi@example.com"], ["e3", "gone", null], ["e4", "a1", "Asha Rao"]]);
  expect(getMany).toHaveBeenCalledTimes(1);
  expect([...getMany.mock.calls[0][0]].sort()).toEqual(["a1", "a2", "gone"]);
  // Nothing is added to what is stored.
  expect(await log.get("e1")).not.toHaveProperty("actorName");
});
