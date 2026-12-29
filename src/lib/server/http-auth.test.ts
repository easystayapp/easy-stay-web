/** Which requests ask Firebase Auth whether the caller's session still stands (see ./auth.ts). */
import { beforeEach, expect, test, vi } from "vitest";
import { makeAuth } from "@/test/factories";

const verifyBearer = vi.fn(async (header: string | null, opts?: { checkRevoked?: boolean }) => (header && opts ? makeAuth("u1") : header ? makeAuth("u1") : null));
vi.mock("./auth", () => ({ verifyBearer }));

const { publicRoute, route, LISTINGS_CACHE } = await import("./http");

const none = { params: Promise.resolve({}) };
const req = (method: string) => new Request("https://easystay.test/api/x", { method, headers: { authorization: "Bearer tok" } });

beforeEach(() => {
  verifyBearer.mockClear();
});

test("reads verify the token only; every write also checks it hasn't been revoked", async () => {
  const handler = route(async () => ({ ok: true }));
  for (const [method, checkRevoked] of [["GET", false], ["HEAD", false], ["POST", true], ["PUT", true], ["PATCH", true], ["DELETE", true]] as const) {
    verifyBearer.mockClear();
    await handler(req(method), none);
    expect([method, verifyBearer.mock.calls]).toEqual([method, [["Bearer tok", { checkRevoked }]]]);
  }
});

test("a revoked session is refused on a write before the handler runs", async () => {
  const { DomainError } = await import("@/lib/domain/errors");
  verifyBearer.mockRejectedValueOnce(new DomainError("unauthenticated", "Your session has expired. Please log in again."));
  const ran = vi.fn(async () => ({ ok: true }));
  const res = await route(ran)(req("POST"), none);
  expect(res.status).toBe(401);
  expect(ran).not.toHaveBeenCalled();
});

test("public routes still never look at the token", async () => {
  await publicRoute(LISTINGS_CACHE, async () => ({ ok: true }))(req("GET"), none);
  expect(verifyBearer).not.toHaveBeenCalled();
});
