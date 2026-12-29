import { afterEach, describe, expect, it, vi } from "vitest";

const revalidateTag = vi.fn();
const unstable_cache = vi.fn();
vi.mock("next/cache", () => ({ revalidateTag, unstable_cache }));

const { _internal, cachedRead, cacheEnabled, expireTags, isCacheTag, MAX_ENTRY_CHARS, NEXT_ENTRY_LIMIT, TAGS } = await import("./cache");

/**
 * What Next's data cache does with a value: JSON in, JSON out, and an entry over 2 MiB, measured
 * as Next writes it, is quietly not stored (next/dist/server/lib/incremental-cache: `set`, with
 * the entry `cacheNewResult` builds in spec-extension/unstable-cache).
 */
function fakeDataCache() {
  const store = new Map<string, string>();
  const refused: number[] = [];
  unstable_cache.mockImplementation((fn: () => Promise<unknown>, key: string[], opts: { revalidate: number }) => async () => {
    const k = key.join("/");
    if (store.has(k)) return JSON.parse(store.get(k)!);
    const result = await fn();
    const body = JSON.stringify(result);
    const itemSize = JSON.stringify({ kind: "FETCH", data: { headers: {}, body, status: 200, url: "" }, revalidate: opts.revalidate }).length;
    if (itemSize > 2 * 1024 * 1024) refused.push(itemSize);
    else store.set(k, body);
    return JSON.parse(body);
  });
  return Object.assign(store, { refused });
}

function inNext() {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("DATA_BACKEND", "firestore");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("tags", () => {
  it("accepts only the tags the site uses", () => {
    for (const t of [TAGS.listings, TAGS.catalog, TAGS.safety, TAGS.listing("aB3_-x"), TAGS.owner("uid123"), TAGS.ratings("p1")]) expect(isCacheTag(t)).toBe(true);
    for (const t of ["", "listing:", "listing:a/b", "owner:..", "foo", "listings ", `listing:${"a".repeat(129)}`, 5, null]) expect(isCacheTag(t)).toBe(false);
  });

  it("a city's lists have a tag made from the city's name alone, however it is written", () => {
    expect(TAGS.listingsIn("Pune")).toBe("listings:city:pune");
    expect(TAGS.listingsIn(" PUNE ")).toBe("listings:city:pune");
    expect(TAGS.listingsIn("Mumbai Metropolitan Region (MMR)")).toBe("listings:city:mumbai-metropolitan-region-mmr");
    expect(TAGS.listingsIn("Delhi-NCR (Gurugram & Noida)")).toBe("listings:city:delhi-ncr-gurugram-noida");
    for (const t of [TAGS.listingsAnywhere, TAGS.listingsIn("Pune"), TAGS.listingsIn("x".repeat(300)), TAGS.listingsIn("Delhi-NCR (Gurugram & Noida)")]) expect(isCacheTag(t)).toBe(true);
    for (const t of ["listings:city:", "listings:city:Pune", "listings:city:a b", "listings:other", `listings:city:${"a".repeat(65)}`]) expect(isCacheTag(t)).toBe(false);
  });

  it("a city no tag can carry gets the tag that empties every list: wider, never wrong", () => {
    for (const city of ["पुणे", "", "  ", "()", undefined, null, 7]) expect(TAGS.listingsIn(city)).toBe("listings");
  });
});

describe("pack/unpack", () => {
  it("keeps dates as dates, at any depth", () => {
    const v = { at: new Date(1_700_000_000_000), list: [{ d: new Date(5) }, null], n: 1, s: "x", o: { $date: "not a date" } };
    const back = _internal.unpack<typeof v>(_internal.pack(v));
    expect(back.at).toBeInstanceOf(Date);
    expect(back.at.getTime()).toBe(1_700_000_000_000);
    expect(back.list[0]!.d.getTime()).toBe(5);
    expect(back).toEqual(v);
  });
  it("keeps null", () => {
    expect(_internal.unpack(_internal.pack(null))).toBeNull();
  });
});

/**
 * What Next does with an entry past its lifetime where nothing waits for it (an API route): it
 * hands the old copy back, however old, and reads again in the background
 * (next/dist/server/web/spec-extension/unstable-cache).
 */
function staleServingCache() {
  const store = new Map<string, { body: string; at: number }>();
  unstable_cache.mockImplementation((fn: () => Promise<unknown>, key: string[], opts: { revalidate: number }) => async () => {
    const k = key.join("/");
    const read = async () => {
      const body = JSON.stringify(await fn());
      store.set(k, { body, at: Date.now() });
      return JSON.parse(body);
    };
    const hit = store.get(k);
    if (!hit) return read();
    if (Date.now() - hit.at > opts.revalidate * 1000) void read();
    return JSON.parse(hit.body);
  });
}

describe("cachedRead, past an entry's lifetime", () => {
  const opts = { key: ["list", "v1"], tags: [TAGS.listings], revalidate: 300 };
  const HOUR = 3_600_000;

  function setUp() {
    inNext();
    staleServingCache();
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    let n = 0;
    return vi.fn(async () => ({ read: ++n, at: new Date(Date.now()) }));
  }
  afterEach(() => vi.useRealTimers());

  it("neverStale: a copy older than the lifetime is never handed back, however long nobody asked", async () => {
    const load = setUp();
    expect((await cachedRead({ ...opts, neverStale: true }, load)).read).toBe(1);
    vi.advanceTimersByTime(3 * HOUR); // a quiet night after a lost invalidation
    const got = await cachedRead({ ...opts, neverStale: true }, load);
    expect(got.read).toBe(2);
    expect(got.at.getTime()).toBe(Date.now());
    // The read Next started to refresh the entry is the one waited for: not a third.
    expect(load).toHaveBeenCalledTimes(2);
    expect((await cachedRead({ ...opts, neverStale: true }, load)).read).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("neverStale: within the lifetime the stored copy is served, with its dates", async () => {
    const load = setUp();
    const first = await cachedRead({ ...opts, neverStale: true }, load);
    vi.advanceTimersByTime(299_000);
    const again = await cachedRead({ ...opts, neverStale: true }, load);
    expect(again).toEqual(first);
    expect(again.at).toBeInstanceOf(Date);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("neverStale: reads for itself when the refresh Next started is already over", async () => {
    const load = setUp();
    await cachedRead({ ...opts, neverStale: true }, load);
    vi.advanceTimersByTime(HOUR);
    // A cache that hands back the old copy and refreshes nothing (as when a refresh is already pending elsewhere).
    unstable_cache.mockImplementation(() => async () => `${Date.now() - HOUR}\n${_internal.pack({ read: 1, at: new Date(0) })}`);
    expect((await cachedRead({ ...opts, neverStale: true }, load)).read).toBe(2);
  });

  it("neverStale: a too-big result is still returned whole", async () => {
    inNext();
    fakeDataCache();
    const big = "x".repeat(MAX_ENTRY_CHARS);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await cachedRead({ ...opts, neverStale: true }, async () => big)).toBe(big);
    warn.mockRestore();
  });

  it("without it, Next's old copy is what the first caller gets", async () => {
    const load = setUp();
    await cachedRead(opts, load);
    vi.advanceTimersByTime(3 * HOUR);
    expect((await cachedRead(opts, load)).read).toBe(1);
    await vi.advanceTimersByTimeAsync(1); // the refresh in the background lands
    expect(load).toHaveBeenCalledTimes(2);
    expect((await cachedRead(opts, load)).read).toBe(2);
  });
});

describe("cachedRead", () => {
  const opts = { key: ["k", "v1"], tags: [TAGS.listings], revalidate: 60 };

  it("is off outside Next and with the memory backend", async () => {
    expect(cacheEnabled()).toBe(false);
    const load = vi.fn(async () => 1);
    expect(await cachedRead(opts, load)).toBe(1);
    expect(unstable_cache).not.toHaveBeenCalled();
  });

  it("reads once, then serves the stored copy with its dates", async () => {
    inNext();
    fakeDataCache();
    const load = vi.fn(async () => ({ at: new Date(42) }));
    const first = await cachedRead(opts, load);
    const second = await cachedRead(opts, load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(second.at).toBeInstanceOf(Date);
    expect(second).toEqual(first);
    expect(unstable_cache).toHaveBeenCalledWith(expect.any(Function), ["k", "v1"], { tags: ["listings"], revalidate: 60 });
  });

  it("shares one read between callers that miss at the same time", async () => {
    inNext();
    unstable_cache.mockImplementation((fn: () => Promise<string>) => fn); // every call a miss
    let release!: () => void;
    const load = vi.fn(() => new Promise<number>((r) => (release = () => r(7))));
    const both = Promise.all([cachedRead(opts, load), cachedRead(opts, load)]);
    await Promise.resolve();
    release();
    expect(await both).toEqual([7, 7]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(unstable_cache).toHaveBeenCalledTimes(2); // both still tag their page
  });

  it("returns a too-big result without storing it, and says so", async () => {
    inNext();
    const store = fakeDataCache();
    const big = "x".repeat(MAX_ENTRY_CHARS);
    const onTooBig = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await cachedRead({ ...opts, onTooBig }, async () => big)).toBe(big);
    expect(store.size).toBe(0);
    expect(onTooBig).toHaveBeenCalledWith(big, _internal.storedSize(_internal.pack(big)));
    warn.mockRestore();
  });

  it("measures an entry as Next stores it: JSON inside JSON, where every quote costs four characters", () => {
    expect(MAX_ENTRY_CHARS).toBe(Math.floor(NEXT_ENTRY_LIMIT * 0.85));
    expect(NEXT_ENTRY_LIMIT).toBe(2 * 1024 * 1024);
    const packed = _internal.pack({ a: "b" }); // {"a":"b"}: 9 characters, 4 of them quotes
    const asNext = JSON.stringify({ kind: "FETCH", data: { headers: {}, body: JSON.stringify(packed), status: 200, url: "" }, revalidate: 31536000 });
    expect(_internal.storedSize(packed)).toBe(asNext.length);
    expect(_internal.storedSize(packed) - _internal.storedSize("")).toBe(9 + 4 * 3);
  });

  it("says so for every result Next would refuse, however far under the old limit its own text is", async () => {
    inNext();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // Listings are mostly short quoted strings: a list whose text is far under 1.9M characters
    // still goes over 2 MiB once Next has escaped it twice.
    const row = { id: "abcdefghijklmnopqrst", a: "", b: "", c: "", d: "", e: "" };
    for (const rows of [10_000, 14_000, 15_000, 16_000, 17_000, 20_000]) {
      const store = fakeDataCache();
      const list = Array.from({ length: rows }, () => row);
      const onTooBig = vi.fn();
      expect(await cachedRead({ ...opts, key: ["rows", String(rows)], onTooBig }, async () => list)).toEqual(list);
      // Nothing is ever dropped by Next without the caller being told.
      expect(store.refused).toEqual([]);
      expect(store.size + onTooBig.mock.calls.length).toBe(1);
      const text = _internal.pack(list).length;
      if (onTooBig.mock.calls.length) expect(_internal.storedSize(_internal.pack(list))).toBeGreaterThan(MAX_ENTRY_CHARS);
      else expect(text).toBeLessThan(MAX_ENTRY_CHARS);
    }
    // The case the old guard missed: text under 1.9M characters, entry over 2 MiB.
    const missed = Array.from({ length: 17_000 }, () => row);
    expect(_internal.pack(missed).length).toBeLessThan(1_900_000);
    expect(_internal.storedSize(_internal.pack(missed))).toBeGreaterThan(NEXT_ENTRY_LIMIT);
    warn.mockRestore();
  });

  it("stores an entry right at the limit and refuses the next character", async () => {
    inNext();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const overhead = _internal.storedSize(_internal.pack(""));
    const fits = "x".repeat(MAX_ENTRY_CHARS - overhead);
    expect(_internal.storedSize(_internal.pack(fits))).toBe(MAX_ENTRY_CHARS);
    for (const [value, stored] of [[fits, 1], [fits + "x", 0]] as const) {
      const store = fakeDataCache();
      const onTooBig = vi.fn();
      await cachedRead({ ...opts, key: ["edge", String(value.length)], onTooBig }, async () => value);
      expect([store.size, onTooBig.mock.calls.length]).toEqual([stored, 1 - stored]);
    }
    warn.mockRestore();
  });

  it("does not store a failed read", async () => {
    inNext();
    const store = fakeDataCache();
    await expect(cachedRead(opts, async () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(store.size).toBe(0);
  });

  it("can be turned off with CACHE=off", async () => {
    inNext();
    vi.stubEnv("CACHE", "off");
    expect(cacheEnabled()).toBe(false);
  });
});

describe("expireTags", () => {
  it("expires each tag once, at once (no stale copy)", () => {
    inNext();
    expireTags(["listings", "listing:a", "listings"]);
    expect(revalidateTag.mock.calls).toEqual([
      ["listings", { expire: 0 }],
      ["listing:a", { expire: 0 }],
    ]);
  });

  it("never throws (Next refuses outside a route handler)", () => {
    inNext();
    revalidateTag.mockImplementation(() => {
      throw new Error("not in a request");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => expireTags(["listings"])).not.toThrow();
    warn.mockRestore();
    revalidateTag.mockReset();
  });

  it("does nothing when the cache is off", () => {
    expireTags(["listings"]);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
