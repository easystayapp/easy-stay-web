/**
 * What the console does through Firebase Auth on the live database: whose account an email is,
 * disabling a banned sign-in, removing a deleted one. Auth is faked here and the data is the
 * in-memory store, with DATA_BACKEND switched to "firestore" so the live branches run.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import { getFileStorage } from "@/lib/server/repositories";
import type { Repositories } from "@/lib/server/repositories/types";

type AuthRecord = { uid: string; email?: string; emailVerified?: boolean; customClaims?: Record<string, unknown> };
const fake = vi.hoisted(() => ({
  records: new Map<string, { uid: string; email?: string; emailVerified?: boolean; customClaims?: Record<string, unknown> }>(),
  calls: [] as string[],
  fail: new Set<string>(),
}));

vi.mock("../../firebase-admin", () => ({ canLookUpUsers: () => true, getAdminApp: () => ({}), adminDb: () => ({}) }));
vi.mock("firebase-admin/auth", () => {
  const missing = () => Object.assign(new Error("no user"), { code: "auth/user-not-found" });
  const step = (name: string) => {
    fake.calls.push(name);
    if (fake.fail.has(name)) throw new Error(`${name} failed`);
  };
  return {
    getAuth: () => ({
      async getUserByEmail(email: string) {
        const hit = [...fake.records.values()].find((r) => r.email?.toLowerCase() === email.toLowerCase());
        if (!hit) throw missing();
        return hit;
      },
      async getUser(uid: string) {
        const hit = fake.records.get(uid);
        if (!hit) throw missing();
        return hit;
      },
      async listUsers() {
        step("listUsers");
        return { users: [...fake.records.values()] };
      },
      async getUsers(ids: { uid: string }[]) {
        return { users: ids.flatMap(({ uid }) => fake.records.get(uid) ?? []) };
      },
      async updateUser(uid: string) {
        step("updateUser");
        if (!fake.records.has(uid)) throw missing();
      },
      async revokeRefreshTokens() {
        step("revokeRefreshTokens");
      },
      async deleteUser(uid: string) {
        step("deleteUser");
        if (!fake.records.delete(uid)) throw missing();
      },
    }),
  };
});

import { deleteAccount } from "./accounts";
import { addAdmin } from "./admin-team";
import { setBan } from "./cases";
import { createFieldListing, createFieldOwner, handoverFieldOwner } from "./field";
import { listUsers } from "./directory";
import { searchUsers } from "./people";
import { deleteMyAccount } from "./privacy";
import { ensureUser } from "../users";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
let repos: Repositories;
const signIn = (r: AuthRecord) => fake.records.set(r.uid, r);
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).map((a) => a.action);

beforeEach(() => {
  repos = createMemoryRepositories();
  fake.records.clear();
  fake.calls.length = 0;
  fake.fail.clear();
  process.env.DATA_BACKEND = "firestore";
});

afterEach(() => {
  process.env.DATA_BACKEND = "memory";
});

/* ------------------------------------------------------------ whose email */

test("an admin is added by the email Firebase Auth holds, never one a person wrote on their own profile", async () => {
  // Mallory typed the boss's address into her own profile; the boss signs in with it for real.
  await repos.docs<Raw>("users").set("mallory", { name: "Mallory", email: "boss@example.com" });
  await repos.docs<Raw>("users").set("boss", { name: "Boss", email: "boss@example.com" });
  signIn({ uid: "mallory", email: "mallory@example.com", emailVerified: true });
  signIn({ uid: "boss", email: "boss@example.com", emailVerified: true });

  await addAdmin(repos, admin, { email: "Boss@Example.com" });
  expect(await repos.docs<Raw>("userMeta").get("boss")).toMatchObject({ admin: true });
  expect(await repos.docs<Raw>("userMeta").get("mallory")).toBeNull();

  // An address nobody signs in with gives nothing to the profile that claims it.
  await repos.docs<Raw>("users").set("mallory2", { name: "Mallory", email: "ceo@example.com" });
  await expect(addAdmin(repos, admin, { email: "ceo@example.com" })).rejects.toMatchObject({ code: "not_found" });
  expect(await repos.docs<Raw>("userMeta").get("mallory2")).toBeNull();

  // Auth lets anyone register an address they don't hold: unverified, it grants nothing either.
  await repos.docs<Raw>("users").set("squatter", { name: "Squatter", email: "cfo@example.com" });
  signIn({ uid: "squatter", email: "cfo@example.com", emailVerified: false });
  await expect(addAdmin(repos, admin, { email: "cfo@example.com" })).rejects.toThrow("isn’t verified");
  expect(await repos.docs<Raw>("userMeta").get("squatter")).toBeNull();
});

async function fieldOwnerWithListing() {
  const o = await createFieldOwner(repos, admin, { name: "Ramesh Rao", phone: "98765 43210" });
  const photos = await Promise.all([1, 2, 3].map((n) => getFileStorage().upload(`properties/${o.id}/p${n}.jpg`, new Uint8Array([1]), "image/jpeg")));
  const made = await createFieldListing(repos, admin, {
    ownerId: o.id,
    input: {
      type: "pg", sharing: "2_sharing", title: "Sri Sai PG", rent: 7500, deposit: 5000, city: "Hyderabad", locality: "Madhapur", address: "Plot 12", geo: null, photos,
      availableFor: "male", whatsapp: "", furnishing: null, food: true, amenities: ["wifi"], electricity: null, availableFrom: null, description: "",
    },
  });
  return { o, listingId: made.listing.id };
}

async function account(uid: string, email: string, profileEmail = email) {
  memoryStore().users.set(uid, { ...makeUser(uid), email: profileEmail });
  await repos.docs<Raw>("users").set(uid, { name: uid, email: profileEmail });
  signIn({ uid, email, emailVerified: true });
}

test("a handover goes to the account Firebase Auth has for the email, not to a profile that claims it", async () => {
  const { o, listingId } = await fieldOwnerWithListing();
  await account("mallory", "mallory@example.com", "ramesh@example.com");
  await expect(handoverFieldOwner(repos, admin, o.id, { account: "ramesh@example.com" })).rejects.toMatchObject({ code: "not_found" });
  expect((await repos.properties.get(listingId))!.ownerId).toBe(o.id);

  await account("ramesh", "ramesh@example.com");
  expect(await handoverFieldOwner(repos, admin, o.id, { account: "ramesh@example.com" })).toMatchObject({ uid: "ramesh", listings: 1 });
  expect((await repos.properties.get(listingId))!.ownerId).toBe("ramesh");
});

test("a handover is not matched by a phone number or a name anyone can type on their profile", async () => {
  const { o, listingId } = await fieldOwnerWithListing();
  await account("mallory", "mallory@example.com");
  await repos.docs<Raw>("users").merge("mallory", { name: "Ramesh Rao", phone: "+919876543210" });
  for (const typed of ["Ramesh Rao", "98765 43210"]) {
    await expect(handoverFieldOwner(repos, admin, o.id, { account: typed })).rejects.toMatchObject({ code: "not_found" });
  }
  expect((await repos.properties.get(listingId))!.ownerId).toBe(o.id);
});

/* -------------------------------------------------------------------- ban */

test("a ban disables the sign-in first: when that fails nothing is marked banned", async () => {
  await repos.docs<Raw>("users").set("u1", { name: "Asha" });
  signIn({ uid: "u1", email: "u1@example.com", emailVerified: true });
  fake.fail.add("updateUser");
  await expect(setBan(repos, admin, "u1", { banned: true, reason: "Spam" })).rejects.toThrow("updateUser failed");
  expect(await repos.docs<Raw>("userMeta").get("u1")).toBeNull();
  expect(await audits()).toEqual([]);

  fake.fail.clear();
  await setBan(repos, admin, "u1", { banned: true, reason: "Spam" });
  expect(await repos.docs<Raw>("userMeta").get("u1")).toMatchObject({ banned: true, bannedReason: "Spam" });
  expect(fake.calls).toEqual(["updateUser", "updateUser", "revokeRefreshTokens"]);
});

test("an account that doesn’t exist, or an admin made by claim, is never banned", async () => {
  await expect(setBan(repos, admin, "ghost", { banned: true, reason: "x" })).rejects.toMatchObject({ code: "not_found" });
  expect(await repos.docs<Raw>("userMeta").get("ghost")).toBeNull();

  signIn({ uid: "root2", email: "root2@example.com", emailVerified: true, customClaims: { admin: true } });
  await expect(setBan(repos, admin, "root2", { banned: true, reason: "x" })).rejects.toMatchObject({ code: "forbidden" });
  expect(await repos.docs<Raw>("userMeta").get("root2")).toBeNull();
  expect(fake.calls).toEqual([]);
});

/* ---------------------------------------------------------------- erasure */

test("a deletion is on the audit log before the sign-in is removed, and can be finished by trying again", async () => {
  seed({ users: [makeUser("o7", true)], properties: [makeProperty({ id: "p7", ownerId: "o7" })] });
  await repos.docs<Raw>("users").set("o7", { name: "Rahul" });
  signIn({ uid: "o7", email: "o7@example.com", emailVerified: true });
  fake.fail.add("deleteUser");

  await expect(deleteAccount(repos, admin, "o7", { reason: "Asked by phone" })).rejects.toThrow("sign-in");
  expect(await repos.users.get("o7")).toBeNull();
  expect(await audits()).toEqual(["user.delete"]);
  expect(fake.records.has("o7")).toBe(true);

  // The profile is gone, but the sign-in is still there: the same action finishes the job.
  fake.fail.clear();
  expect(await deleteAccount(repos, admin, "o7", { reason: "Asked by phone" })).toMatchObject({ ok: true });
  expect(fake.records.has("o7")).toBe(false);
  await expect(deleteAccount(repos, admin, "o7", { reason: "Asked by phone" })).rejects.toMatchObject({ code: "not_found" });
});

test("deleting your own account writes the audit entry even when removing the sign-in fails", async () => {
  seed({ users: [makeUser("s7")] });
  signIn({ uid: "s7", email: "s7@example.com", emailVerified: true });
  fake.fail.add("deleteUser");
  await expect(deleteMyAccount(repos, makeAuth("s7"), { confirm: "DELETE" })).rejects.toThrow("sign-in");
  expect(await repos.users.get("s7")).toBeNull();
  expect(await audits()).toEqual(["user.delete_self"]);
});

test("two profiles with one email: the one whose sign-in was deleted is tagged, in the list and in lookup", async () => {
  await repos.docs<Raw>("users").set("old", { name: "Asha", email: "asha@example.com" });
  await repos.docs<Raw>("users").set("new", { name: "Asha", email: "asha@example.com" });
  signIn({ uid: "new", email: "asha@example.com" });
  const tags = (items: { id: string; signInDeleted: boolean }[]) => Object.fromEntries(items.map((u) => [u.id, u.signInDeleted]));
  expect(tags((await listUsers(repos, admin)).items)).toEqual({ old: true, new: false });
  expect(tags((await searchUsers(repos, admin, "asha@example.com")).items)).toEqual({ old: true, new: false });
  // Not known is not deleted: a failed read must never mark everyone.
  fake.fail.add("listUsers");
  expect(tags((await listUsers(repos, admin)).items)).toEqual({ old: false, new: false });
});

test("a session left open doesn’t bring a deleted account’s profile back; a new person still gets one", async () => {
  await expect(ensureUser(repos, makeAuth("deleted1"))).rejects.toMatchObject({ code: "unauthenticated" });
  expect(await repos.users.get("deleted1")).toBeNull();
  signIn({ uid: "fresh1", email: "fresh1@example.com" });
  await ensureUser(repos, makeAuth("fresh1"));
  expect(await repos.users.get("fresh1")).not.toBeNull();
});
