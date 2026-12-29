/** The website's side of cache sync, checked against the Cloud Function's own code (functions/src). */
import { describe, expect, it } from "vitest";
import { signCacheSync as functionSigns } from "../../../functions/src/sign";
import { tagsFor, TAG_PATTERN as FUNCTION_TAG_PATTERN, type Data, type Write } from "../../../functions/src/tags";
import { isCacheTag, TAG_PATTERN } from "./cache";
import { checkCacheSync, MAX_AGE_MS, MAX_BODY } from "./cache-sync";

const SECRET = "test-secret";
const NOW = 1_800_000_000_000;

function signed(body: string, at = NOW) {
  return { at: String(at), signature: functionSigns(SECRET, at, body), body };
}

describe("checkCacheSync", () => {
  const body = JSON.stringify({ tags: ["listings", "listing:abc", "listings"] });

  it("accepts what the function signs, without repeats", () => {
    const r = signed(body);
    expect(checkCacheSync(SECRET, r.at, r.signature, r.body, NOW)).toEqual({ ok: true, tags: ["listings", "listing:abc"] });
  });

  it("refuses a wrong secret, a changed body or a missing signature", () => {
    const r = signed(body);
    expect(checkCacheSync("other", r.at, r.signature, r.body, NOW)).toMatchObject({ ok: false, status: 401 });
    expect(checkCacheSync(SECRET, r.at, r.signature, body.replace("abc", "abd"), NOW)).toMatchObject({ ok: false, status: 401 });
    expect(checkCacheSync(SECRET, r.at, null, r.body, NOW)).toMatchObject({ ok: false, status: 401 });
    expect(checkCacheSync(SECRET, r.at, "zz", r.body, NOW)).toMatchObject({ ok: false, status: 401 });
  });

  it("refuses an old or future timestamp, and a signature moved to another time", () => {
    const old = signed(body, NOW - MAX_AGE_MS - 1);
    expect(checkCacheSync(SECRET, old.at, old.signature, body, NOW)).toMatchObject({ ok: false, status: 401 });
    const future = signed(body, NOW + MAX_AGE_MS + 1);
    expect(checkCacheSync(SECRET, future.at, future.signature, body, NOW)).toMatchObject({ ok: false, status: 401 });
    const r = signed(body);
    expect(checkCacheSync(SECRET, String(NOW + 1), r.signature, body, NOW)).toMatchObject({ ok: false, status: 401 });
    expect(checkCacheSync(SECRET, null, r.signature, body, NOW)).toMatchObject({ ok: false, status: 401 });
  });

  it("refuses unknown tags, no tags and bad JSON, even when signed", () => {
    for (const b of [JSON.stringify({ tags: ["listings", "users:x"] }), JSON.stringify({ tags: [] }), JSON.stringify({}), "nope"]) {
      const r = signed(b);
      expect(checkCacheSync(SECRET, r.at, r.signature, r.body, NOW)).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("refuses a large body before checking anything", () => {
    const r = signed("x".repeat(MAX_BODY + 1));
    expect(checkCacheSync(SECRET, r.at, r.signature, r.body, NOW)).toMatchObject({ ok: false, status: 413 });
  });
});

describe("tagsFor (the Cloud Function)", () => {
  const prop = { title: "Room", ownerId: "u1", status: "Active", totalViews: 3, periodViews: 1, dailyViews: { "20261213": 1 } };
  const t = (w: Write, before: Data, after: Data) => tagsFor(w, before, after);

  it("uses the website's tag pattern", () => {
    expect(FUNCTION_TAG_PATTERN.source).toBe(TAG_PATTERN.source);
  });

  it("ignores page views on a listing", () => {
    const after = { ...prop, totalViews: 4, periodViews: 2, dailyViews: { "20261213": 2 } };
    expect(t({ kind: "property", id: "p1" }, prop, after)).toEqual([]);
  });

  it("expires lists, the page and the owner when a listing changes, is created or deleted", () => {
    const want = ["listings", "listing:p1", "owner:u1"];
    expect(t({ kind: "property", id: "p1" }, prop, { ...prop, title: "Big room" })).toEqual(want);
    expect(t({ kind: "property", id: "p1" }, undefined, prop)).toEqual(want);
    expect(t({ kind: "property", id: "p1" }, prop, undefined)).toEqual(want);
    // A field added or removed counts too.
    expect(t({ kind: "property", id: "p1" }, prop, { ...prop, rating: { average: 4 } })).toEqual(want);
  });

  it("ignores a listing past its date being marked expired: it was already off every page", () => {
    const now = 1_800_000_000_000;
    const live = { ...prop, status: "ACTIVE", expiresAt: now - 60_000, updatedAt: 5 };
    const settle = (before: Data, after: Data) => tagsFor({ kind: "property", id: "p1" }, before, after, now);
    expect(settle(live, { ...live, status: "EXPIRED" })).toEqual([]);
    expect(settle(live, { ...live, status: "EXPIRED", updatedAt: 6, totalViews: 9 })).toEqual([]);
    // Anything else is a change people can see.
    const want = ["listings", "listing:p1", "owner:u1"];
    expect(settle({ ...live, expiresAt: now + 60_000 }, { ...live, expiresAt: now + 60_000, status: "EXPIRED" })).toEqual(want);
    expect(settle(live, { ...live, status: "EXPIRED", title: "Other" })).toEqual(want);
    expect(settle(live, { ...live, status: "PAUSED" })).toEqual(want);
    expect(settle({ ...live, status: "PAUSED" }, { ...live, status: "EXPIRED" })).toEqual(want);
    expect(settle({ ...live, expiresAt: 0 }, { ...live, expiresAt: 0, status: "EXPIRED" })).toEqual(want);
  });

  it("expires both owners when a listing moves", () => {
    expect(t({ kind: "property", id: "p1" }, prop, { ...prop, ownerId: "u2" })).toEqual(["listings", "listing:p1", "owner:u1", "owner:u2"]);
  });

  it("does not care how Firestore orders a map", () => {
    expect(t({ kind: "property", id: "p1" }, { ...prop, geo: { lat: 1, lng: 2 } }, { ...prop, geo: { lng: 2, lat: 1 } })).toEqual([]);
  });

  it("expires the page when its contact buttons or safety facts change", () => {
    expect(t({ kind: "propertyPrivate", id: "p1" }, { method: "Both" }, { method: "Call" })).toEqual(["listing:p1"]);
    expect(t({ kind: "safety", id: "p1" }, undefined, { hidden: true })).toEqual(["listing:p1", "safety"]);
  });

  it("expires an owner only for what their pages show", () => {
    const user = { name: "Asha", createdAt: 1, saved: ["p1"], lastSignInAt: 5 };
    expect(t({ kind: "user", id: "u1" }, user, { ...user, saved: ["p1", "p2"], lastSignInAt: 6 })).toEqual([]);
    expect(t({ kind: "user", id: "u1" }, user, { ...user, name: "Asha R" })).toEqual(["owner:u1"]);
    // Without createdAt, the first sign-in stands in for the join date.
    const old = { name: "Asha", lastSignInAt: 5 };
    expect(t({ kind: "user", id: "u1" }, old, { ...old, lastSignInAt: 6 })).toEqual(["owner:u1"]);
  });

  it("expires a listing's ratings when one of them changes", () => {
    expect(t({ kind: "review", id: "p1_u9" }, undefined, { propertyId: "p1", stars: 5 })).toEqual(["ratings:p1"]);
    expect(t({ kind: "review", id: "p1_u9" }, { propertyId: "p1", verified: false }, { propertyId: "p1", verified: true })).toEqual(["ratings:p1"]);
  });

  it("expires the catalog (and listings, for city names) on content changes", () => {
    expect(t({ kind: "city", id: "hyd" }, { name: "Hyderabad" }, { name: "Hyderabad (HYD)" })).toEqual(["catalog", "listings"]);
    expect(t({ kind: "content", id: "home" }, { faqs: [] }, { faqs: [{ q: 1 }] })).toEqual(["catalog"]);
  });

  it("only produces tags the endpoint accepts, and drops ids it would refuse", () => {
    const writes: [Write, Data, Data][] = [
      [{ kind: "property", id: "p1" }, undefined, prop],
      [{ kind: "propertyPrivate", id: "p1" }, undefined, { method: "Call" }],
      [{ kind: "user", id: "u1" }, undefined, { name: "A" }],
      [{ kind: "review", id: "r" }, undefined, { propertyId: "p1" }],
      [{ kind: "safety", id: "p1" }, undefined, { hidden: false }],
      [{ kind: "city", id: "c" }, undefined, { name: "C" }],
      [{ kind: "content", id: "home" }, undefined, { faqs: [] }],
    ];
    for (const [w, b, a] of writes) {
      const tags = t(w, b, a);
      expect(tags.length).toBeGreaterThan(0);
      expect(tags.every(isCacheTag)).toBe(true);
    }
    expect(t({ kind: "property", id: "weird id/1" }, undefined, prop)).toEqual(["listings", "owner:u1"]);
  });
});
