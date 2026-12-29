import { afterEach, beforeEach, expect, test, vi } from "vitest";

const get = vi.fn(async () => ({ size: 1 }));
// The detailed report reads one city: no real database in tests.
vi.mock("@/lib/server/firebase-admin", () => ({ adminDb: () => ({ collection: () => ({ limit: () => ({ get }) }) }) }));

const { GET } = await import("./route");

const TOKEN = "s3cret-health-token";
const call = async (url = "https://easystay.test/api/health", headers?: Record<string, string>) => {
  const res = await GET(new Request(url, { headers }));
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, cache: res.headers.get("cache-control") };
};

beforeEach(() => {
  vi.stubEnv("HEALTH_TOKEN", TOKEN);
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567");
  vi.stubEnv("VERCEL_REGION", "bom1");
  get.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test("without the token it says only that the server is up: no environment, version or database read", async () => {
  for (const [url, headers] of [
    ["https://easystay.test/api/health", undefined],
    ["https://easystay.test/api/health?token=wrong", undefined],
    ["https://easystay.test/api/health?token=", undefined],
    ["https://easystay.test/api/health", { "x-health-token": "wrong" }],
    ["https://easystay.test/api/health", { "x-health-token": `${TOKEN}x` }],
    ["https://easystay.test/api/health", { "x-health-token": TOKEN.slice(0, -1) }],
    ["https://easystay.test/api/health", { "x-health-token": "" }],
  ] as const) {
    expect(await call(url, headers)).toEqual({ status: 200, body: { ok: true }, cache: "no-store" });
  }
  expect(get).not.toHaveBeenCalled();
});

test("with the token, in the header or the query, it gives the full report", async () => {
  for (const [url, headers] of [
    ["https://easystay.test/api/health", { "x-health-token": TOKEN }],
    [`https://easystay.test/api/health?token=${TOKEN}`, undefined],
    // The header is the one that counts when both are sent.
    ["https://easystay.test/api/health?token=wrong", { "x-health-token": TOKEN }],
  ] as const) {
    const { body } = await call(url, headers);
    expect(body).toMatchObject({ ok: true, commit: "abcdef1", region: "bom1", node: process.version, firestore: "ok (1 city read)" });
    expect(body.env).toMatchObject({ DATA_BACKEND: true });
  }
  expect(get).toHaveBeenCalledTimes(3);
});

test("with no HEALTH_TOKEN set, nobody gets the full report", async () => {
  for (const value of ["", "   "]) {
    vi.stubEnv("HEALTH_TOKEN", value);
    expect((await call("https://easystay.test/api/health?token=", { "x-health-token": "" })).body).toEqual({ ok: true });
    expect((await call(`https://easystay.test/api/health?token=${encodeURIComponent(value)}`, { "x-health-token": "undefined" })).body).toEqual({ ok: true });
  }
  expect(get).not.toHaveBeenCalled();
});

test("the full report still never carries a secret's value", async () => {
  vi.stubEnv("FIREBASE_PRIVATE_KEY", "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----");
  const text = JSON.stringify((await call(undefined, { "x-health-token": TOKEN })).body);
  expect(text).not.toContain("abc\\n");
  expect(text).not.toContain(TOKEN);
});
