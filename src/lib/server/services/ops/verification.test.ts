import { beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { verificationId, type Verification } from "@/lib/domain/ops";
import { getPrivateStorage } from "@/lib/server/repositories";
import { createDocUploadTicket, reviewVerification, setHealthScore, setVerified } from "./verification";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const DAY = 86_400_000;
let repos: Repositories;
const safety = (id: string) => repos.docs<Raw>("propertySafety").get(id);

async function submitted(kind: Verification["kind"], subjectId: string, over: Partial<Verification> = {}) {
  const id = verificationId(subjectId, kind);
  await repos.docs<Verification>("verifications").set(id, {
    kind, subjectId, ownerId: "vo1", status: "pending", files: [], documentType: kind === "kyc" ? "aadhaar" : null, expiresAt: null,
    reviewerId: null, reviewNote: null, submittedAt: Date.now() - DAY, reviewedAt: null, ...over,
  });
  return id;
}

beforeEach(() => {
  repos = createMemoryRepositories();
  seed({ users: [makeUser("vo1", true)], properties: [makeProperty({ id: "vp1", ownerId: "vo1" }), makeProperty({ id: "vp2", ownerId: "vo1" })] });
});

test("an NOC is approved only with a real expiry: a date ahead, within ten years", async () => {
  const t = Date.now();
  const id = await submitted("noc_fire", "vp1", { expiresAt: t + 300 * DAY });
  for (const expiresAt of ["next year", Number.NaN, t - DAY, t + 11 * 365 * DAY, 1_800_000_000]) {
    await expect(reviewVerification(repos, admin, id, { decision: "approve", expiresAt })).rejects.toMatchObject({ code: "invalid_input", details: { expiresAt: "invalid" } });
  }
  expect(await repos.docs<Raw>("verifications").get(id)).toMatchObject({ status: "pending", expiresAt: t + 300 * DAY });
  expect(await safety("vp1")).toBeNull();

  await reviewVerification(repos, admin, id, { decision: "approve", expiresAt: t + 400 * DAY });
  expect(await repos.docs<Raw>("verifications").get(id)).toMatchObject({ status: "approved", expiresAt: t + 400 * DAY, reviewerId: "a1" });
  expect((await safety("vp1"))!.noc).toMatchObject({ fire: t + 400 * DAY });

  // Left out, the owner's own date stands; one that has passed since they sent it is asked for again.
  const kept = await submitted("noc_electrical", "vp1", { expiresAt: t + 90 * DAY });
  await reviewVerification(repos, admin, kept, { decision: "approve" });
  expect((await safety("vp1"))!.noc).toMatchObject({ electrical: t + 90 * DAY });
  const lapsed = await submitted("noc_structural", "vp1", { expiresAt: t - DAY });
  await expect(reviewVerification(repos, admin, lapsed, { decision: "approve" })).rejects.toMatchObject({ details: { expiresAt: "invalid" } });
});

test("a submission is decided once, even when two admins decide at the same moment", async () => {
  const id = await submitted("photos", "vp1");
  // The second admin's read happened before the first one's decision was saved.
  const real = repos.docs.bind(repos);
  const stale: Repositories = {
    ...repos,
    docs: <T extends { id: string }>(path: string) => {
      const store = real<T>(path);
      if (path !== "verifications") return store;
      return { ...store, get: async (docId: string) => ({ ...(await store.get(docId))!, status: "pending" }) as T };
    },
  };
  await reviewVerification(repos, admin, id, { decision: "reject", note: "Photos are of another building" });
  await expect(reviewVerification(stale, admin, id, { decision: "approve" })).rejects.toThrow("Already reviewed.");
  expect(await repos.docs<Raw>("verifications").get(id)).toMatchObject({ status: "rejected", reviewNote: "Photos are of another building" });
  expect((await safety("vp1"))?.photosVerified).not.toBe(true);
  expect((await repos.docs<Raw>("auditLog").query({ limit: 10 })).map((a) => a.action)).toEqual(["verification.reject"]);
});

test("rejecting an owner's new KYC takes the owner-verified mark off their listings", async () => {
  const id = await submitted("kyc", "vo1");
  await reviewVerification(repos, admin, id, { decision: "approve" });
  expect(await safety("vp1")).toMatchObject({ ownerKycVerified: true });
  expect(await safety("vp2")).toMatchObject({ ownerKycVerified: true });
  // Something else the team recorded on the listing.
  await setHealthScore(repos, admin, "vp1", { score: 80, publish: true });

  // They send new documents (the same record, pending again), and these are refused.
  await submitted("kyc", "vo1");
  await reviewVerification(repos, admin, id, { decision: "reject", note: "Name doesn't match" });
  expect(await safety("vp1")).toMatchObject({ ownerKycVerified: false, healthScore: 80, healthPublished: true });
  expect(await safety("vp2")).toMatchObject({ ownerKycVerified: false });
  expect(await repos.docs<Raw>("userMeta").get("vo1")).toMatchObject({ kyc: "rejected" });
});

test("a health score is only saved for an id that can be a listing's", async () => {
  for (const id of ["vp1/private/contact", "../users/vo1", ""]) {
    await expect(setHealthScore(repos, admin, id, { score: 50 })).rejects.toMatchObject({ code: "invalid_input" });
  }
  expect(await repos.docs<Raw>("propertySafety").query({ limit: 10 })).toEqual([]);
  await setHealthScore(repos, admin, "vp1", { score: 50 });
  expect(await safety("vp1")).toMatchObject({ healthScore: 50, healthPublished: false });
});

test("a document upload is signed for the size the file was checked at", async () => {
  const sign = vi.spyOn(getPrivateStorage(), "presignUpload");
  await createDocUploadTicket(repos, makeAuth("vo1"), { contentType: "application/pdf", size: 204_800 });
  expect(sign).toHaveBeenCalledWith(expect.stringContaining("owners-kyc-docs/vo1/"), "application/pdf", 204_800);
  sign.mockRestore();
});

test("the Verified tick is given only with a note of how the place was confirmed", async () => {
  const log = async () => (await repos.docs<Raw>("auditLog").query({ limit: 20 })).filter((a) => a.action === "listing.verified");
  for (const note of [undefined, "", "   ", 42]) {
    await expect(setVerified(repos, admin, "vp1", { verified: true, note })).rejects.toMatchObject({ code: "invalid_input", details: { note: "required" } });
  }
  expect((await safety("vp1"))?.verified ?? false).toBe(false);
  expect(await log()).toEqual([]);

  await setVerified(repos, admin, "vp1", { verified: true, note: `  Visited on 20 Dec, met the owner ${"x".repeat(400)}` });
  expect(await safety("vp1")).toMatchObject({ verified: true, verifiedAt: expect.any(Number) });
  const [entry] = await log();
  expect(entry).toMatchObject({ before: false, after: true });
  expect(entry.note).toMatch(/^Visited on 20 Dec, met the owner x+$/);
  expect(String(entry.note)).toHaveLength(300);

  // Taking it off needs no note.
  await setVerified(repos, admin, "vp1", { verified: false });
  expect(await safety("vp1")).toMatchObject({ verified: false, verifiedAt: null });
});
