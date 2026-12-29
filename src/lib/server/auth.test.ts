import { afterEach, beforeEach, expect, test, vi } from "vitest";

const verifyIdToken = vi.fn();
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken }) }));
vi.mock("./firebase-admin", async (original) => ({ ...(await original<typeof import("./firebase-admin")>()), getAdminApp: () => ({}) }));

const { verifyBearer } = await import("./auth");
const { canLookUpUsers } = await import("./firebase-admin");

const decoded = { uid: "u1", email: "u1@example.com", email_verified: true, auth_time: 1_800_000_000 };

beforeEach(() => {
  verifyIdToken.mockReset().mockResolvedValue(decoded);
  for (const k of ["FIREBASE_SERVICE_ACCOUNT", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "FIREBASE_AUTH_EMULATOR_HOST"]) vi.stubEnv(k, "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test("no token, no caller", async () => {
  expect(await verifyBearer(null)).toBeNull();
  expect(await verifyBearer("Basic abc")).toBeNull();
  expect(verifyIdToken).not.toHaveBeenCalled();
});

test("a read checks the token itself, with no call to Firebase Auth", async () => {
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "{}");
  expect(await verifyBearer("Bearer tok")).toMatchObject({ uid: "u1", emailVerified: true, authTime: 1_800_000_000_000, idToken: "tok" });
  await verifyBearer("Bearer tok", { checkRevoked: false });
  expect(verifyIdToken.mock.calls).toEqual([["tok", false], ["tok", false]]);
});

test("a write also asks Firebase Auth whether the session was revoked or the account disabled", async () => {
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "{}");
  await verifyBearer("Bearer tok", { checkRevoked: true });
  expect(verifyIdToken).toHaveBeenCalledWith("tok", true);
  // What the Admin SDK throws for a revoked session or a disabled or deleted account.
  for (const code of ["auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found"]) {
    verifyIdToken.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    await expect(verifyBearer("Bearer tok", { checkRevoked: true })).rejects.toMatchObject({ code: "unauthenticated" });
  }
});

test("the check is skipped where the server has no credentials to look a user up (local, in-memory)", async () => {
  expect(canLookUpUsers()).toBe(false);
  await verifyBearer("Bearer tok", { checkRevoked: true });
  expect(verifyIdToken).toHaveBeenLastCalledWith("tok", false);
  // The Auth emulator needs none.
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");
  expect(canLookUpUsers()).toBe(true);
  await verifyBearer("Bearer tok", { checkRevoked: true });
  expect(verifyIdToken).toHaveBeenLastCalledWith("tok", true);
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "");
  vi.stubEnv("FIREBASE_CLIENT_EMAIL", "sa@example.iam.gserviceaccount.com");
  expect(canLookUpUsers()).toBe(false);
  vi.stubEnv("FIREBASE_PRIVATE_KEY", "key");
  expect(canLookUpUsers()).toBe(true);
});
