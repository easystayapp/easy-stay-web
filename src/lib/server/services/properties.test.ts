import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { emptySummary } from "@/lib/domain/rating";
import { emptyFilters } from "@/lib/domain/search";
import type { Property } from "@/lib/domain/types";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import { PATHS, type Repositories } from "@/lib/server/repositories/types";
import {
  MANAGED_IN_APP,
  applyAction,
  createProperty,
  featuredProperties,
  homeFeed,
  getPropertyDetail,
  getPropertyStats,
  listOwnerListings,
  ANON_VIEWS_PER_ADDRESS,
  CANDIDATE_LIMIT,
  recordView,
  searchProperties,
  searchSuggestions,
  similarStays,
  topOwners,
  updateProperty,
} from "./properties";

const ownerAuth = makeAuth("o1");
const seekerAuth = makeAuth("s1");
let repos: Repositories;

beforeEach(() => {
  seed({
    users: [makeUser("o1", true), makeUser("s1")],
    properties: [
      makeProperty({ id: "p1", ownerId: "o1", adminBlocked: true, adminBlockReason: "Fake photos" }),
      makeProperty({ id: "p2", ownerId: "o1", unitId: "u1" }),
      makeProperty({ id: "p3", ownerId: "o1", status: "rented", adminBlocked: true, adminBlockReason: "Scam" }),
    ],
  });
  repos = createMemoryRepositories();
});

test("seeker gets not_found for a blocked listing", async () => {
  await expect(getPropertyDetail(repos, "p1", seekerAuth)).rejects.toMatchObject({ code: "not_found" });
});

test("seeker gets not_found for a blocked rented listing", async () => {
  await expect(getPropertyDetail(repos, "p3", seekerAuth)).rejects.toMatchObject({ code: "not_found" });
});

test("owner still opens their blocked listing", async () => {
  await expect(getPropertyDetail(repos, "p1", ownerAuth)).resolves.toBeTruthy();
});

test.each(["publish", "resume", "repost"])("%s refused while blocked", async (action) => {
  await expect(applyAction(repos, ownerAuth, "p1", action)).rejects.toThrow("Blocked by EasyStay: Fake photos");
});

test("a listing with a unitId stays read-only", async () => {
  await expect(applyAction(repos, ownerAuth, "p2", "pause")).rejects.toThrow(MANAGED_IN_APP);
});

test("pause still allowed while blocked", async () => {
  await expect(applyAction(repos, ownerAuth, "p1", "pause")).resolves.toMatchObject({ adminBlockReason: "Fake photos" });
});

test("owner list shows the block reason", async () => {
  const r = await listOwnerListings(repos, ownerAuth);
  expect(r.items.find((i) => i.id === "p1")?.adminBlockReason).toBe("Fake photos");
});

test("only the owner's detail view carries the block reason", async () => {
  expect((await getPropertyDetail(repos, "p1", ownerAuth)).adminBlockReason).toBe("Fake photos");
});

test("an owner can mark an EasyStay-hidden listing rented", async () => {
  seed({ properties: [makeProperty({ id: "p4", ownerId: "o1" })] });
  await repos.docs("propertySafety").set("p4", { hidden: true });
  await expect(applyAction(repos, ownerAuth, "p4", "mark_rented")).resolves.toMatchObject({ status: "rented" });
});

/* ------------------------------------------------------------ city lists */

describe("lists of a city", () => {
  const rated = (owner: number): Property["ratingSummary"] => ({
    ...emptySummary(),
    count: 3,
    average: owner,
    factors: { ...emptySummary().factors, owner: { sum: owner * 3, count: 3 } },
  });

  beforeEach(() => {
    seed({
      users: [makeUser("o2", true)],
      properties: [
        makeProperty({ id: "hyd", ownerId: "o1", title: "Lakeview PG", ratingSummary: rated(4) }),
        makeProperty({ id: "blr", ownerId: "o2", title: "Lakeside PG", location: { city: "Bengaluru", locality: "Gachibowli Layout", address: "", geo: null }, ratingSummary: rated(5) }),
      ],
    });
  });

  test("featured stays are the asked city's only, whatever its letter case", async () => {
    expect((await featuredProperties(repos, "Hyderabad")).map((c) => c.id)).toEqual(expect.arrayContaining(["hyd"]));
    expect((await featuredProperties(repos, "Hyderabad")).map((c) => c.id)).not.toContain("blr");
    expect((await featuredProperties(repos, "hyderabad")).map((c) => c.id)).toContain("hyd");
    expect((await featuredProperties(repos, " BENGALURU ")).map((c) => c.id)).toEqual(["blr"]);
  });

  test("top owners are the asked city's only", async () => {
    expect((await topOwners(repos, "Hyderabad")).map((o) => o.propertyId)).toEqual(["hyd"]);
    expect((await topOwners(repos, "bengaluru")).map((o) => o.propertyId)).toEqual(["blr"]);
  });

  test("suggestions come from the asked city, whatever its letter case", async () => {
    const names = async (city: string) => (await searchSuggestions(repos, "lake", city)).filter((s) => s.kind === "property").map((s) => s.label);
    expect(await names("Hyderabad")).toEqual(["Lakeview PG"]);
    expect(await names("hyderabad")).toEqual(["Lakeview PG"]);
    expect(await names("Bengaluru")).toEqual(["Lakeside PG"]);
  });

  test("search keeps to its city too", async () => {
    expect((await searchProperties(repos, emptyFilters("bengaluru"))).items.map((c) => c.id)).toEqual(["blr"]);
  });
});

/* ------------------------------------------- a city behind many newer listings */

describe("a city's listings when other cities have more newer ones than one read holds", () => {
  const DAY = 86_400_000;
  const old = new Date(Date.now() - 5 * DAY);
  const rated: Property["ratingSummary"] = { ...emptySummary(), count: 3, average: 4, factors: { ...emptySummary().factors, owner: { sum: 12, count: 3 } } };

  beforeEach(() => {
    seed({
      users: [makeUser("o2", true)],
      properties: [
        makeProperty({ id: "old-hyd", ownerId: "o1", title: "Quiet Corner PG", publishedAt: old, ratingSummary: rated }),
        ...Array.from({ length: CANDIDATE_LIMIT + 5 }, (_, i) =>
          makeProperty({ id: `blr${i}`, ownerId: "o2", publishedAt: new Date(), location: { city: "Bengaluru", locality: "Indiranagar", address: "", geo: null } }),
        ),
      ],
    });
  });

  test("search, featured, top owners and suggestions still find them", async () => {
    expect((await searchProperties(repos, emptyFilters("Hyderabad"))).items.map((c) => c.id)).toContain("old-hyd");
    expect((await featuredProperties(repos, "hyderabad")).map((c) => c.id)).toContain("old-hyd");
    expect((await topOwners(repos, "Hyderabad")).map((o) => o.propertyId)).toContain("old-hyd");
    expect((await searchSuggestions(repos, "quiet", "Hyderabad")).map((s) => s.label)).toContain("Quiet Corner PG");
  });

  test("the read asks for the city's spellings, so the database can do the narrowing", async () => {
    const find = vi.spyOn(repos.properties, "findCandidates");
    await searchProperties(repos, emptyFilters("hyderabad"));
    expect(find).toHaveBeenLastCalledWith(expect.anything(), CANDIDATE_LIMIT, ["Hyderabad", "hyderabad", "HYDERABAD"]);
  });

  test("a city the catalog doesn't have is still matched as before, from a read of every city", async () => {
    seed({ properties: [makeProperty({ id: "goa", ownerId: "o1", publishedAt: new Date(Date.now() + DAY), location: { city: "Panaji", locality: "Fontainhas", address: "", geo: null } })] });
    const find = vi.spyOn(repos.properties, "findCandidates");
    expect((await searchProperties(repos, emptyFilters("panaji"))).items.map((c) => c.id)).toEqual(["goa"]);
    expect(find).toHaveBeenLastCalledWith(expect.anything(), CANDIDATE_LIMIT, []);
  });
});

/* -------------------------------------------------------- hidden by EasyStay */

describe("a listing EasyStay hid", () => {
  beforeEach(async () => {
    seed({ properties: [makeProperty({ id: "h1", ownerId: "o1" }), makeProperty({ id: "h2", ownerId: "o1", status: "rented" }), makeProperty({ id: "v1", ownerId: "o1" })] });
    await repos.docs("propertySafety").set("h1", { hidden: true });
    await repos.docs("propertySafety").set("h2", { hidden: true });
    await repos.docs("propertySafety").set("v1", { hidden: false });
  });

  test("is not found for anyone but its owner, whatever its status", async () => {
    for (const id of ["h1", "h2"]) {
      await expect(getPropertyDetail(repos, id, seekerAuth)).rejects.toMatchObject({ code: "not_found" });
      await expect(getPropertyDetail(repos, id, null)).rejects.toMatchObject({ code: "not_found" });
      await expect(getPropertyDetail(repos, id, ownerAuth)).resolves.toMatchObject({ id });
    }
    await expect(getPropertyDetail(repos, "v1", seekerAuth)).resolves.toMatchObject({ id: "v1" });
  });

  test("counts no views", async () => {
    expect(await recordView(repos, "h1", seekerAuth, null)).toEqual({ counted: false });
    expect(await recordView(repos, "h1", null, "device-1234")).toEqual({ counted: false });
    expect((await repos.properties.get("h1"))?.viewCount).toBe(0);
    expect(await recordView(repos, "v1", seekerAuth, null)).toEqual({ counted: true });
  });
});

test("counting a view never loads the listing's private contact", async () => {
  seed({ properties: [makeProperty({ id: "v2", ownerId: "o1" })] });
  const get = vi.spyOn(repos.properties, "get");
  expect(await recordView(repos, "v2", seekerAuth, null)).toEqual({ counted: true });
  expect(get).not.toHaveBeenCalled();
});

describe("views from people who aren't signed in", () => {
  test("one network address counts a set number of views of a listing a day, whatever device ids it sends", async () => {
    seed({ properties: [makeProperty({ id: "v3", ownerId: "o1" }), makeProperty({ id: "v4", ownerId: "o1" })] });
    for (let i = 0; i < ANON_VIEWS_PER_ADDRESS; i++) {
      expect(await recordView(repos, "v3", null, `device-${1000 + i}`, "203.0.113.7")).toEqual({ counted: true });
    }
    // The script keeps inventing devices: nothing more is counted from there today.
    expect(await recordView(repos, "v3", null, "device-9999", "203.0.113.7")).toEqual({ counted: false });
    expect((await repos.properties.getPublic("v3"))?.viewCount).toBe(ANON_VIEWS_PER_ADDRESS);
    // Another listing, another address and signed-in people are unaffected.
    expect(await recordView(repos, "v4", null, "device-9999", "203.0.113.7")).toEqual({ counted: true });
    expect(await recordView(repos, "v3", null, "device-9999", "198.51.100.2")).toEqual({ counted: true });
    expect(await recordView(repos, "v3", seekerAuth, null, "203.0.113.7")).toEqual({ counted: true });
  });

  test("the address itself is never stored", async () => {
    seed({ properties: [makeProperty({ id: "v5", ownerId: "o1" })] });
    await recordView(repos, "v5", null, "device-1234", "203.0.113.7");
    const counters = await repos.docs<{ id: string }>(PATHS.rateLimits).query({});
    expect(counters.length).toBe(1);
    expect(JSON.stringify(counters)).not.toContain("203.0.113");
  });
});

/* ------------------------------------------------------- settling expired */

describe("settling listings past their date", () => {
  const DAY = 86_400_000;

  test("a listing past its date is stored as expired when its owner opens their list", async () => {
    seed({ properties: [makeProperty({ id: "old", ownerId: "o1", expiresAt: new Date(Date.now() - DAY) })] });
    const r = await listOwnerListings(repos, ownerAuth);
    expect(r.items.find((i) => i.id === "old")?.status).toBe("expired");
    expect(memoryStore().properties.get("old")?.status).toBe("expired");
  });

  test("a repost made while the list was being read is not undone", async () => {
    const stale = makeProperty({ id: "re", ownerId: "o1", expiresAt: new Date(Date.now() - DAY) });
    // Stored: already reposted (from the app, or another tab). The list read came just before.
    seed({ properties: [{ ...stale, publishedAt: new Date(), expiresAt: new Date(Date.now() + 15 * DAY) }] });
    vi.spyOn(repos.properties, "listByOwner").mockResolvedValue([stale]);
    await listOwnerListings(repos, ownerAuth);
    expect(memoryStore().properties.get("re")).toMatchObject({ status: "active" });
    expect(memoryStore().properties.get("re")!.expiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  test("only a listing still live and past its date is touched", async () => {
    const past = new Date(Date.now() - DAY);
    seed({
      properties: [
        makeProperty({ id: "paused", ownerId: "o1", status: "paused", expiresAt: past }),
        makeProperty({ id: "managed", ownerId: "o1", unitId: "u9", expiresAt: past }),
        makeProperty({ id: "fresh", ownerId: "o1" }),
        makeProperty({ id: "due", ownerId: "o1", expiresAt: past }),
      ],
    });
    const now = new Date();
    expect(await Promise.all(["paused", "managed", "fresh", "due", "nope"].map((id) => repos.properties.expireIfDue(id, now)))).toEqual([false, false, false, true, false]);
    expect(["paused", "managed", "fresh", "due"].map((id) => memoryStore().properties.get(id)?.status)).toEqual(["paused", "active", "active", "expired"]);
  });

  test("a failed write doesn't fail the owner's list", async () => {
    seed({ properties: [makeProperty({ id: "old", ownerId: "o1", expiresAt: new Date(Date.now() - DAY) })] });
    vi.spyOn(repos.properties, "expireIfDue").mockRejectedValue(new Error("down"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(listOwnerListings(repos, ownerAuth)).resolves.toMatchObject({ counts: { expired: 1 } });
    error.mockRestore();
  });
});

/* ------------------------------------------------------------ view stats */

describe("views per day", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("a view at 02:00 IST shows on the day it was counted under (UTC, as the app counts)", async () => {
    // 02:00 IST on 29 Dec is 20:30 UTC on 28 Dec: the app and the server count it under 28 Dec.
    vi.useFakeTimers({ now: new Date("2026-12-29T02:00:00+05:30"), toFake: ["Date"] });
    seed({ properties: [makeProperty({ id: "seen", ownerId: "o1", publishedAt: new Date("2026-12-20T10:00:00+05:30"), expiresAt: new Date("2027-01-04T10:00:00+05:30") })] });
    expect(await recordView(repos, "seen", seekerAuth, null)).toEqual({ counted: true });
    const stats = await getPropertyStats(repos, ownerAuth, "seen");
    expect(stats.last7.map((d) => d.date)).toEqual(["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]);
    expect(stats.last7.at(-1)).toEqual({ date: "2026-12-28", count: 1 });
    expect([stats.totalViews, stats.last30Views]).toEqual([1, 1]);
  });

  test("views later the same IST day land on the next UTC day's bar", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-29T02:00:00+05:30"), toFake: ["Date"] });
    seed({ users: [makeUser("s2")], properties: [makeProperty({ id: "seen", ownerId: "o1", publishedAt: new Date("2026-12-20T10:00:00+05:30"), expiresAt: new Date("2027-01-04T10:00:00+05:30") })] });
    await recordView(repos, "seen", seekerAuth, null);
    vi.setSystemTime(new Date("2026-12-29T09:00:00+05:30"));
    await recordView(repos, "seen", makeAuth("s2"), null);
    const stats = await getPropertyStats(repos, ownerAuth, "seen");
    expect(stats.last7.slice(-2)).toEqual([{ date: "2026-12-28", count: 1 }, { date: "2026-12-29", count: 1 }]);
    expect(stats.last30Views).toBe(2);
  });
});

/* ------------------------------------------------------------------ city */

describe("a listing's city", () => {
  const draft = (city: string) => ({ type: "pg", sharing: "2_sharing", title: "Lakeview PG", city });

  test("must be one EasyStay offers, and is stored as the catalog spells it", async () => {
    await expect(createProperty(repos, ownerAuth, draft("Atlantis"), false)).rejects.toMatchObject({ code: "invalid_input", details: { city: "Choose a city from the list." } });
    const made = await createProperty(repos, ownerAuth, draft(" hyderabad "), false);
    expect(made.input.city).toBe("Hyderabad");
    expect((await repos.properties.get(made.id))?.location.city).toBe("Hyderabad");
  });

  test("a listing keeps a city that is no longer offered, but can't move to an unknown one", async () => {
    seed({ properties: [makeProperty({ id: "old-city", ownerId: "o1", status: "draft", location: { city: "Warangal", locality: "Hanamkonda", address: "", geo: null } })] });
    await expect(updateProperty(repos, ownerAuth, "old-city", draft("Warangal"))).resolves.toMatchObject({ input: { city: "Warangal" } });
    await expect(updateProperty(repos, ownerAuth, "old-city", draft("Atlantis"))).rejects.toMatchObject({ code: "invalid_input" });
    await expect(updateProperty(repos, ownerAuth, "old-city", draft("Bengaluru"))).resolves.toMatchObject({ input: { city: "Bengaluru" } });
  });
});

describe("lists answered in one request", () => {
  const at = (id: string, locality: string, count = 0, average: number | null = null, city = "Hyderabad") =>
    makeProperty({ id, ownerId: "o1", location: { city, locality, address: "", geo: null }, ratingSummary: { ...emptySummary(), count, average } });

  test("similar stays stay in the locality when it has enough, and widen to the city when not", async () => {
    seed({ users: [makeUser("o1", true)], properties: [at("k1", "Kukatpally", 0, null, "Pune"), at("k2", "Kukatpally", 0, null, "Pune"), at("k3", "Kukatpally", 0, null, "Pune"), at("k4", "Kukatpally", 0, null, "Pune"), at("m1", "Madhapur", 0, null, "Pune")] });
    repos = createMemoryRepositories();
    const near = await similarStays(repos, { id: "k1", city: "Pune", locality: "Kukatpally" });
    expect(near.area).toBe("Kukatpally");
    expect(near.items.map((x) => x.id).sort()).toEqual(["k2", "k3", "k4"]);
    const wide = await similarStays(repos, { id: "m1", city: "Pune", locality: "Madhapur" });
    expect(wide.area).toBe("Pune");
    expect(wide.items.map((x) => x.id).sort()).toEqual(["k1", "k2", "k3", "k4"]);
  });

  test("the home feed holds what the separate lists say, and only well-rated places as top rated", async () => {
    seed({ users: [makeUser("o1", true)], properties: [at("good", "Kukatpally", 50, 4.6), at("poor", "Kukatpally", 50, 3.1), at("new", "Kukatpally")] });
    repos = createMemoryRepositories();
    const feed = await homeFeed(repos, "Hyderabad");
    expect(feed.latest).toEqual((await searchProperties(repos, emptyFilters("Hyderabad"))).items);
    expect(feed.featured).toEqual(await featuredProperties(repos, "Hyderabad"));
    expect(feed.owners).toEqual(await topOwners(repos, "Hyderabad"));
    expect(feed.topRated.map((x) => x.id)).toEqual(["good"]);
  });
});
