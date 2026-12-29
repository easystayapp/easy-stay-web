import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import { getFileStorage } from "@/lib/server/repositories";
import type { Repositories } from "@/lib/server/repositories/types";
import { deleteMyAccount, markNotificationsRead } from "./privacy";

type Raw = { id: string } & Record<string, unknown>;
const DAY = 86_400_000;
let repos: Repositories;
const put = (path: string, id: string, d: Record<string, unknown>) => repos.docs<Raw>(path).set(id, d);
const count = (path: string, field: string, value: unknown) => repos.docs<Raw>(path).count([[field, "==", value]]);

beforeEach(() => {
  repos = createMemoryRepositories();
});

test("deleting your account removes your profile and listing photos, and your name from everything others keep", async () => {
  const photo = await getFileStorage().upload("properties/e1/a.jpg", new Uint8Array([1]), "image/jpeg");
  seed({ users: [makeUser("e1", true), makeUser("e2")], properties: [makeProperty({ id: "pe1", ownerId: "e1", photos: [photo] })] });
  // More threads and notifications than one read or one write holds.
  for (let i = 0; i < 450; i++) await put("enquiries", `x${i}_e1`, { propertyId: `x${i}`, seekerId: "e1", ownerId: "o9", seekerName: "Asha", ownerName: "Owner", status: "open", lastMessageAt: 1000 + i });
  for (let i = 0; i < 5; i++) await put("enquiries", `pe1_s${i}`, { propertyId: "pe1", seekerId: `s${i}`, ownerId: "e1", seekerName: "Seeker", ownerName: "Rahul", status: "accepted", lastMessageAt: 5000 });
  await put("enquiries", "x1_e2", { propertyId: "x1", seekerId: "e2", ownerId: "o9", seekerName: "Someone else", ownerName: "Owner", status: "open", lastMessageAt: 1 });
  for (let i = 0; i < 520; i++) await put("notifications", `e1_${i}`, { userId: "e1", title: "Hello", read: false, at: i });
  await put("notifications", "e2_1", { userId: "e2", title: "Hello", read: false, at: 1 });
  await put("reviews", "r_x1_e1", { propertyId: "x1", userId: "e1", reviewerName: "Asha Rao", text: "Good place" });
  await put("reviews", "r_x1_e2", { propertyId: "x1", userId: "e2", reviewerName: "Someone else", text: "Fine" });
  await put("visits", "x1_e1", { propertyId: "x1", ownerId: "o9", seekerUid: "e1", seekerName: "Asha Rao", seekerPhone: "9876543210", status: "REQUESTED" });
  await put("visits", "x1_e2", { propertyId: "x1", ownerId: "o9", seekerUid: "e2", seekerName: "Someone else", seekerPhone: "9000000000", status: "REQUESTED" });
  await put("planRequests", "e1", { uid: "e1", tier: "MULTI", name: "Asha Rao", phone: "+919876543210" });
  await put("userMeta", "e1", { consents: { core: true, marketing: true } });

  await expect(deleteMyAccount(repos, makeAuth("e1"), {})).rejects.toThrow("DELETE");
  expect(await deleteMyAccount(repos, makeAuth("e1"), { confirm: "DELETE" })).toEqual({ ok: true });

  expect(await repos.users.get("e1")).toBeNull();
  expect(await repos.properties.get("pe1")).toBeNull();
  expect(await getFileStorage().stat("properties/e1/a.jpg")).toBeNull();
  expect(await repos.docs<Raw>("userMeta").get("e1")).toBeNull();
  expect(await repos.docs<Raw>("planRequests").get("e1")).toBeNull();
  // Every thread, on either side of it, past the first 400.
  expect(await count("enquiries", "seekerName", "Asha")).toBe(0);
  expect(await count("enquiries", "seekerName", "Deleted user")).toBe(450);
  expect(await count("enquiries", "ownerName", "Deleted user")).toBe(5);
  expect(await repos.docs<Raw>("enquiries").get("x449_e1")).toMatchObject({ status: "closed", ownerName: "Owner" });
  expect(await count("notifications", "userId", "e1")).toBe(0);
  expect(await repos.docs<Raw>("reviews").get("r_x1_e1")).toMatchObject({ reviewerName: "Deleted user", text: "Good place" });
  expect(await repos.docs<Raw>("visits").get("x1_e1")).toMatchObject({ seekerName: "Deleted user", seekerPhone: "", status: "REQUESTED" });

  // Nobody else's records are touched.
  expect(await repos.users.get("e2")).not.toBeNull();
  expect(await repos.docs<Raw>("enquiries").get("x1_e2")).toMatchObject({ seekerName: "Someone else", status: "open" });
  expect(await count("notifications", "userId", "e2")).toBe(1);
  expect(await repos.docs<Raw>("reviews").get("r_x1_e2")).toMatchObject({ reviewerName: "Someone else" });
  expect(await repos.docs<Raw>("visits").get("x1_e2")).toMatchObject({ seekerName: "Someone else", seekerPhone: "9000000000" });

  // On the audit log, without the name or email that was just erased.
  const log = await repos.docs<Raw>("auditLog").query({ limit: 10 });
  expect(log).toMatchObject([{ action: "user.delete_self", actorId: "e1", targetId: "e1", before: { listings: 1 } }]);
  expect(JSON.stringify(log)).not.toContain("e1@example.com");
});

test("an owner with a running paid plan, or properties with rooms, can't delete their own account yet", async () => {
  seed({ users: [makeUser("e3", true)], properties: [makeProperty({ id: "pe3", ownerId: "e3" })] });
  const me = makeAuth("e3");
  await put("users", "e3", { name: "Rahul", role: "owner", plan: { tier: "PREMIUM", activeUntil: Date.now() + DAY } });
  await expect(deleteMyAccount(repos, me, { confirm: "DELETE" })).rejects.toThrow("paid plan");

  await put("users", "e3", { name: "Rahul", role: "owner", plan: { tier: "PREMIUM", activeUntil: Date.now() - DAY } });
  await put("buildings", "be3", { ownerId: "e3", name: "PG" });
  await expect(deleteMyAccount(repos, me, { confirm: "DELETE" })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("properties with rooms") });

  await repos.docs<Raw>("buildings").delete("be3");
  await put("userMeta", "e3", { admin: true });
  await expect(deleteMyAccount(repos, me, { confirm: "DELETE" })).rejects.toThrow("admin team");
  // Refused each time with nothing removed.
  expect(await repos.users.get("e3")).not.toBeNull();
  expect(await repos.properties.get("pe3")).not.toBeNull();
  expect(await repos.docs<Raw>("auditLog").query({ limit: 10 })).toEqual([]);

  await repos.docs<Raw>("userMeta").delete("e3");
  expect(await deleteMyAccount(repos, me, { confirm: "DELETE" })).toEqual({ ok: true });
  expect(await repos.users.get("e3")).toBeNull();
});

test("only your own, well-formed notification ids are marked read", async () => {
  const me = makeAuth("n1");
  await put("notifications", "n1_1_abc", { userId: "n1", read: false, at: 1 });
  await put("notifications", "n2_1_abc", { userId: "n2", read: false, at: 1 });
  await expect(markNotificationsRead(repos, me, ["n1_1_abc", "n1_/../../users/n2"])).rejects.toMatchObject({ code: "invalid_input" });
  expect(await repos.docs<Raw>("notifications").get("n1_1_abc")).toMatchObject({ read: false });

  await markNotificationsRead(repos, me, ["n1_1_abc", "n2_1_abc", 7]);
  expect(await repos.docs<Raw>("notifications").get("n1_1_abc")).toMatchObject({ read: true });
  expect(await repos.docs<Raw>("notifications").get("n2_1_abc")).toMatchObject({ read: false });
});

test("deleting an account clears the name from every review and visit, however many there are", async () => {
  seed({ users: [makeUser("e4")] });
  for (let i = 0; i < 1250; i++) {
    await put("reviews", `r_x${i}_e4`, { propertyId: `x${i}`, userId: "e4", reviewerName: "Asha Rao" });
    await put("visits", `x${i}_e4`, { propertyId: `x${i}`, ownerId: "o9", seekerUid: "e4", seekerName: "Asha Rao", seekerPhone: "9876543210" });
  }
  await deleteMyAccount(repos, makeAuth("e4"), { confirm: "DELETE" });
  expect(await count("reviews", "reviewerName", "Deleted user")).toBe(1250);
  expect(await count("visits", "seekerName", "Deleted user")).toBe(1250);
  expect(await count("visits", "seekerPhone", "")).toBe(1250);
});

test("deleting an account clears the name from every thread, also when more than a page share one time or have none", async () => {
  seed({ users: [makeUser("e5", true)] });
  for (let i = 0; i < 950; i++) {
    await put("enquiries", `a${i}_e5`, { seekerId: "e5", ownerId: "o9", seekerName: "Asha", ownerName: "Owner", status: "open", lastMessageAt: 7000 });
    await put("enquiries", `b${i}_s`, { seekerId: "s1", ownerId: "e5", seekerName: "Seeker", ownerName: "Asha", status: "open", lastMessageAt: 7000 });
  }
  await put("enquiries", "older_e5", { seekerId: "e5", ownerId: "o9", seekerName: "Asha", ownerName: "Owner", status: "open", lastMessageAt: 1 });
  await put("enquiries", "untimed_e5", { seekerId: "e5", ownerId: "o9", seekerName: "Asha", ownerName: "Owner", status: "open" });
  await deleteMyAccount(repos, makeAuth("e5"), { confirm: "DELETE" });
  expect(await count("enquiries", "seekerName", "Deleted user")).toBe(952);
  expect(await count("enquiries", "ownerName", "Deleted user")).toBe(950);
  expect(await count("enquiries", "status", "open")).toBe(0);
});
