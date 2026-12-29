/** The signed-in routes that cap how often one person may call them (src/lib/server/rate-limit.ts). */
import { beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeUser, seed } from "@/test/factories";
import { USER_LIMITS } from "@/lib/server/rate-limit";

const fileCase = vi.fn(async () => ({ id: "c1" }));
const createDocUploadTicket = vi.fn(async () => ({ mode: "unsupported", path: "x" }));
const uploadDocThroughServer = vi.fn(async () => ({ path: "x" }));
let caller = "u1";

vi.mock("@/lib/server/auth", () => ({ verifyBearer: async () => makeAuth(caller) }));
vi.mock("@/lib/server/services/ops/cases", () => ({ fileCase }));
vi.mock("@/lib/server/services/ops/verification", () => ({ createDocUploadTicket, uploadDocThroughServer, KYC_FOLDER: "owners-kyc-docs/" }));

const { POST: report } = await import("./reports/route");
const { POST: docUpload } = await import("./me/verifications/upload/route");

const none = { params: Promise.resolve({}) };
const post = (path: string, body: unknown) =>
  new Request(`https://easystay.test${path}`, { method: "POST", headers: { authorization: "Bearer t", "content-type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  caller = "u1";
  seed({ users: [makeUser("u1"), makeUser("u2")] });
  vi.clearAllMocks();
});

test("reports and grievances: a set number a person a day, refused before anything is filed", async () => {
  const { max, message } = USER_LIMITS.reports;
  expect(max).toBe(20);
  for (let i = 0; i < max; i++) expect((await report(post("/api/reports", { reason: "spam" }), none)).status).toBe(200);
  const refused = await report(post("/api/reports", { reason: "spam" }), none);
  expect(refused.status).toBe(403);
  expect((await refused.json()).error).toMatchObject({ code: "not_eligible", message });
  expect(fileCase).toHaveBeenCalledTimes(max);
  caller = "u2";
  expect((await report(post("/api/reports", { reason: "spam" }), none)).status).toBe(200);
});

test("verification uploads: a set number a person a day, whichever way the file is sent", async () => {
  const { max, message } = USER_LIMITS.documents;
  expect(max).toBe(20);
  const path = "/api/me/verifications/upload";
  for (let i = 0; i < max - 1; i++) expect((await docUpload(post(path, { contentType: "application/pdf", size: 10 }), none)).status).toBe(200);
  const form = new FormData();
  form.set("file", new File([new Uint8Array(4)], "a.pdf", { type: "application/pdf" }));
  const multipart = () => new Request(`https://easystay.test${path}`, { method: "POST", headers: { authorization: "Bearer t" }, body: form });
  expect((await docUpload(multipart(), none)).status).toBe(200);
  const refused = await docUpload(post(path, { contentType: "application/pdf", size: 10 }), none);
  expect([refused.status, (await refused.json()).error.message]).toEqual([403, message]);
  expect((await docUpload(multipart(), none)).status).toBe(403);
  expect(createDocUploadTicket.mock.calls.length + uploadDocThroughServer.mock.calls.length).toBe(max);
});
