/** The website's side of cache sync, checked against the Cloud Function's own code (functions/src). */
import { describe, expect, it } from "vitest";
import { signCacheSync as functionSigns } from "../../../functions/src/sign";
import { cityTagSlug as functionCitySlug, forOlderSite, tagsFor, TAG_PATTERN as FUNCTION_TAG_PATTERN, type Data, type Write } from "../../../functions/src/tags";
import { citySpellings, type City } from "@/lib/domain/content";
import { cityTagSlug, isCacheTag, TAG_PATTERN, TAGS } from "./cache";
import { checkCacheSync, MAX_AGE_MS, MAX_BODY } from "./cache-sync";
import { candidatesEntry } from "./repositories/firestore/candidates";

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

  it("accepts the city tags, and still the one tag that empties every list (an older function sends only that)", () => {
    for (const tags of [["listings:any", "listings:city:pune", "listing:abc"], ["listings"]]) {
      const r = signed(JSON.stringify({ tags }));
      expect(checkCacheSync(SECRET, r.at, r.signature, r.body, NOW)).toEqual({ ok: true, tags });
    }
  });

  it("refuses a large body before checking anything", () => {
    const r = signed("x".repeat(MAX_BODY + 1));
    expect(checkCacheSync(SECRET, r.at, r.signature, r.body, NOW)).toMatchObject({ ok: false, status: 413 });
  });
});

describe("tagsFor (the Cloud Function)", () => {
  const prop = { title: "Room", ownerId: "u1", status: "ACTIVE", city: "Pune", totalViews: 3, periodViews: 1, dailyViews: { "20261213": 1 } };
  const t = (w: Write, before: Data, after: Data) => tagsFor(w, before, after);

  it("uses the website's tag pattern", () => {
    expect(FUNCTION_TAG_PATTERN.source).toBe(TAG_PATTERN.source);
  });

  it("ignores page views on a listing", () => {
    const after = { ...prop, totalViews: 4, periodViews: 2, dailyViews: { "20261213": 2 } };
    expect(t({ kind: "property", id: "p1" }, prop, after)).toEqual([]);
  });

  it("expires its city's lists, the page and the owner when a listing changes, is created or deleted", () => {
    const want = ["listings:any", "listings:city:pune", "listing:p1", "owner:u1"];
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
    const want = ["listings:any", "listings:city:pune", "listing:p1", "owner:u1"];
    expect(settle({ ...live, expiresAt: now + 60_000 }, { ...live, expiresAt: now + 60_000, status: "EXPIRED" })).toEqual(want);
    expect(settle(live, { ...live, status: "EXPIRED", title: "Other" })).toEqual(want);
    expect(settle(live, { ...live, status: "PAUSED" })).toEqual(want);
    // Paused, then marked expired: its page changes, but it was on no list.
    expect(settle({ ...live, status: "PAUSED" }, { ...live, status: "EXPIRED" })).toEqual(["listing:p1", "owner:u1"]);
    expect(settle({ ...live, expiresAt: 0 }, { ...live, expiresAt: 0, status: "EXPIRED" })).toEqual(want);
  });

  it("expires both owners when a listing moves", () => {
    expect(t({ kind: "property", id: "p1" }, prop, { ...prop, ownerId: "u2" })).toEqual(["listings:any", "listings:city:pune", "listing:p1", "owner:u1", "owner:u2"]);
  });

  /* What the website keeps, as its Firestore adapter tags it (repositories/firestore/candidates.ts). */
  const catalog = [
    { name: "Pune", label: "Pune" },
    { name: "Hyderabad", label: "Hyderabad" },
    { name: "Mumbai Metropolitan Region (MMR)", label: "Mumbai" },
  ] as City[];
  const cached = {
    pune: candidatesEntry(500, citySpellings("Pune", catalog)).tags,
    hyderabad: candidatesEntry(500, citySpellings("Hyderabad", catalog)).tags,
    mumbai: candidatesEntry(1000, citySpellings("Mumbai", catalog)).tags,
    everyCity: candidatesEntry(1000, []).tags,
  };
  /** The cached lists a set of expired tags empties. */
  const emptied = (tags: string[]) => Object.entries(cached).filter(([, own]) => own.some((x) => tags.includes(x))).map(([name]) => name);

  it("makes a city's tag exactly as the website does", () => {
    for (const city of ["Pune", " pune ", "PUNE", "Mumbai Metropolitan Region (MMR)", "Delhi-NCR (Gurugram & Noida)", "पुणे", "", "x".repeat(300), undefined, 7]) {
      expect(functionCitySlug(city)).toBe(cityTagSlug(city));
    }
  });

  it("a change in Pune leaves Hyderabad's cached list in place", () => {
    expect(emptied(t({ kind: "property", id: "p1" }, prop, { ...prop, rent: 9000 }))).toEqual(["pune", "everyCity"]);
    // Whichever way the city is written on the listing.
    expect(emptied(t({ kind: "property", id: "p1" }, undefined, { ...prop, city: "pune" }))).toEqual(["pune", "everyCity"]);
    expect(emptied(t({ kind: "property", id: "p1" }, { ...prop, city: "Mumbai Metropolitan Region (MMR)" }, undefined))).toEqual(["mumbai", "everyCity"]);
    expect(emptied(t({ kind: "property", id: "p1" }, undefined, { ...prop, city: "Mumbai" }))).toEqual(["mumbai", "everyCity"]);
  });

  it("a listing that moves to another city expires both cities' lists", () => {
    const tags = t({ kind: "property", id: "p1" }, prop, { ...prop, city: "Hyderabad" });
    expect(tags).toEqual(["listings:any", "listings:city:pune", "listings:city:hyderabad", "listing:p1", "owner:u1"]);
    expect(emptied(tags)).toEqual(["pune", "hyderabad", "everyCity"]);
  });

  it("a listing that is live neither before nor after is on no list: only its page and owner are expired", () => {
    const paused = { ...prop, status: "PAUSED" };
    expect(t({ kind: "property", id: "p1" }, paused, { ...paused, title: "Big room" })).toEqual(["listing:p1", "owner:u1"]);
    expect(t({ kind: "property", id: "p1" }, paused, { ...paused, status: "RENTED" })).toEqual(["listing:p1", "owner:u1"]);
    expect(t({ kind: "property", id: "p1" }, paused, undefined)).toEqual(["listing:p1", "owner:u1"]);
    // Going live or leaving is a change to its city's lists.
    expect(emptied(t({ kind: "property", id: "p1" }, paused, prop))).toEqual(["pune", "everyCity"]);
    expect(emptied(t({ kind: "property", id: "p1" }, prop, paused))).toEqual(["pune", "everyCity"]);
  });

  it("a live listing with no city, or a city no tag can carry, empties every list", () => {
    expect(emptied(t({ kind: "property", id: "p1" }, undefined, { ...prop, city: "पुणे" }))).toEqual(["pune", "hyderabad", "mumbai", "everyCity"]);
    expect(t({ kind: "property", id: "p1" }, undefined, { ...prop, city: undefined })).toEqual(["listings:any", "listings", "listing:p1", "owner:u1"]);
  });

  it("the tag for every list still empties them all", () => {
    expect(emptied([TAGS.listings])).toEqual(["pune", "hyderabad", "mumbai", "everyCity"]);
    // A city renamed changes the name on every listing read.
    expect(emptied(t({ kind: "city", id: "hyd" }, { name: "Hyderabad" }, { name: "Hyderabad (HYD)" }))).toEqual(["pune", "hyderabad", "mumbai", "everyCity"]);
  });

  it("for a website older than the city tags, the same notice is sent with the one tag it knows", () => {
    expect(forOlderSite(["listings:any", "listings:city:pune", "listing:p1", "owner:u1"])).toEqual(["listings", "listing:p1", "owner:u1"]);
    // Nothing to change: nothing to send again.
    expect(forOlderSite(["listing:p1", "owner:u1"])).toBeNull();
    expect(forOlderSite(["catalog", "listings"])).toBeNull();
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
    expect(t({ kind: "property", id: "weird id/1" }, undefined, prop)).toEqual(["listings:any", "listings:city:pune", "owner:u1"]);
  });
});
