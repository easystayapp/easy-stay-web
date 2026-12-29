import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { R2_TIMEOUT_MS, createR2FileStorage, r2ClientConfig } from "./index";
import { r2Configured, r2Settings } from "./config";

beforeEach(() => {
  vi.stubEnv("R2_BUCKET", "media");
  vi.stubEnv("R2_PUBLIC_URL", "https://media.easystay.test/");
  vi.stubEnv("R2_ACCOUNT_ID", "acct");
  vi.stubEnv("R2_ACCESS_KEY_ID", "AKIDEXAMPLE");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "secret");
  vi.stubEnv("R2_ENDPOINT", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const signedHeaders = (url: string) => new URL(url).searchParams.get("X-Amz-SignedHeaders")!.split(";");

test("a presigned upload only accepts the size the server approved", async () => {
  const ticket = (await createR2FileStorage().presignUpload("properties/u1/a.jpg", "image/jpeg", 12_345))!;
  // Signed, so R2 refuses a PUT whose Content-Length is anything else.
  expect(signedHeaders(ticket.uploadUrl)).toEqual(expect.arrayContaining(["content-length", "content-type", "cache-control", "host"]));
  // The browser sets Content-Length itself (scripts can't): it is not among the headers to send.
  expect(Object.keys(ticket.headers).map((h) => h.toLowerCase()).sort()).toEqual(["cache-control", "content-type"]);
  expect(ticket).toMatchObject({ method: "PUT", path: "properties/u1/a.jpg", url: "https://media.easystay.test/properties/u1/a.jpg" });
});

test("a different approved size gives a different signature", async () => {
  const s = createR2FileStorage();
  const sig = async (size: number) => new URL((await s.presignUpload("properties/u1/a.jpg", "image/jpeg", size))!.uploadUrl).searchParams.get("X-Amz-Signature");
  vi.useFakeTimers({ now: new Date("2026-12-29T10:00:00Z"), toFake: ["Date"] });
  try {
    expect(await sig(100)).not.toBe(await sig(101));
    expect(await sig(100)).toBe(await sig(100));
  } finally {
    vi.useRealTimers();
  }
});

test("without a size the upload is signed as before", async () => {
  const ticket = (await createR2FileStorage().presignUpload("properties/u1/a.jpg", "image/jpeg"))!;
  expect(signedHeaders(ticket.uploadUrl)).not.toContain("content-length");
  expect(signedHeaders(ticket.uploadUrl)).toEqual(expect.arrayContaining(["content-type", "cache-control"]));
});

test("requests to R2 give up after ten seconds, connecting or waiting", () => {
  expect(R2_TIMEOUT_MS).toBe(10_000);
  expect(r2ClientConfig(r2Settings()).requestHandler).toEqual({ requestTimeout: 10_000, connectionTimeout: 10_000 });
});

test("private storage builds no public URL and tells browsers not to keep the file", async () => {
  const s = createR2FileStorage({ private: true });
  expect(s.publicUrl("owners-kyc-docs/u1/a.pdf")).toBe("");
  const ticket = (await s.presignUpload("owners-kyc-docs/u1/a.pdf", "application/pdf", 10))!;
  expect(ticket.headers["Cache-Control"]).toBe("private, no-store");
});

test("settings say what is missing", () => {
  expect(r2Configured()).toBe(true);
  vi.stubEnv("R2_PUBLIC_URL", "");
  expect(() => r2Settings()).toThrow("R2_PUBLIC_URL is not set");
  expect(() => r2Settings({ private: true })).not.toThrow();
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "");
  expect(r2Configured()).toBe(false);
});
