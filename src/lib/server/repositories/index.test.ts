import { afterEach, beforeEach, expect, test, vi } from "vitest";

const loaded = vi.fn();
const stat = vi.fn(async () => ({ size: 3, contentType: "image/png" }));
// Stands for the R2 adapter and the AWS SDK it pulls in: the factory runs when the module is first loaded.
vi.mock("./r2", () => {
  loaded();
  return { createR2FileStorage: (opts: { private?: boolean } = {}) => ({ publicUrl: () => "from-adapter", stat, private: !!opts.private }) };
});

const g = globalThis as { __easyStayFiles?: unknown; __easyStayPrivate?: unknown };

beforeEach(() => {
  delete g.__easyStayFiles;
  delete g.__easyStayPrivate;
  vi.stubEnv("STORAGE_BACKEND", "r2");
  vi.stubEnv("R2_BUCKET", "media");
  vi.stubEnv("R2_PUBLIC_URL", "https://media.easystay.test");
  vi.stubEnv("R2_ACCOUNT_ID", "acct");
  vi.stubEnv("R2_ACCESS_KEY_ID", "AKIDEXAMPLE");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete g.__easyStayFiles;
  delete g.__easyStayPrivate;
});

test("the R2 adapter (and the AWS SDK) is loaded on the first file operation, not with the registry", async () => {
  const { getFileStorage, getPrivateStorage, getRepositories, storageBackend } = await import("./index");
  await getRepositories();
  expect(storageBackend()).toBe("r2");
  const files = getFileStorage();
  // Public URLs need no SDK: every listing read builds them.
  expect(files.publicUrl("properties/u1/a b.jpg")).toBe("https://media.easystay.test/properties/u1/a%20b.jpg");
  expect(getPrivateStorage().publicUrl("owners-kyc-docs/u1/a.pdf")).toBe("");
  expect(loaded).not.toHaveBeenCalled();

  expect(await files.stat("properties/u1/a.jpg")).toEqual({ size: 3, contentType: "image/png" });
  expect(await files.stat("properties/u1/b.jpg")).toBeTruthy();
  expect(loaded).toHaveBeenCalledTimes(1);
  expect(stat).toHaveBeenCalledTimes(2);
  expect(getFileStorage()).toBe(files);
});

test("missing R2 settings are still reported when storage is asked for, not on first use", async () => {
  const { getFileStorage } = await import("./index");
  vi.stubEnv("R2_PUBLIC_URL", "");
  expect(() => getFileStorage()).toThrow("R2_PUBLIC_URL is not set");
});
