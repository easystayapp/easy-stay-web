import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { toAppReportReason } from "@/lib/domain/ops";
import { fileCase } from "./cases";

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

