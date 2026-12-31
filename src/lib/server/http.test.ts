import { expect, test } from "vitest";
import { DomainError } from "@/lib/domain/errors";
import { GET as home } from "@/app/api/home/route";
import { GET as similar } from "@/app/api/properties/similar/route";
import { GET as featured } from "@/app/api/properties/featured/route";
import { GET as ratings } from "@/app/api/properties/[id]/ratings/route";
import { GET as safety } from "@/app/api/properties/[id]/safety/route";
import { GET as search } from "@/app/api/properties/route";
import { GET as detail } from "@/app/api/properties/[id]/route";
import { makeProperty, makeUser, seed } from "@/test/factories";
import { LISTINGS_CACHE, MAX_S_MAXAGE, RATINGS_CACHE, cacheControlFor, publicCacheControl, publicRoute, route } from "./http";

const PRIVATE = "private, no-store";
const none = { params: Promise.resolve({}) };
const get = (url = "https://easystay.test/api/x", headers?: Record<string, string>) => new Request(url, { headers });

test("a public response is fresh for at most a minute, whatever a route asks for", () => {
  expect(publicCacheControl(LISTINGS_CACHE)).toBe("public, s-maxage=10, stale-while-revalidate=0");
  expect(publicCacheControl(RATINGS_CACHE)).toBe("public, s-maxage=10, stale-while-revalidate=0");
  // The CDN copy isn't expired with the data cache: a change has to reach lists within 10 s.
  for (const c of [LISTINGS_CACHE, RATINGS_CACHE]) expect(c.sMaxAge + c.staleWhileRevalidate).toBeLessThanOrEqual(10);
  expect(publicCacheControl({ sMaxAge: 3600, staleWhileRevalidate: 600 })).toBe(`public, s-maxage=${MAX_S_MAXAGE}, stale-while-revalidate=600`);
  expect(publicCacheControl({ sMaxAge: -5, staleWhileRevalidate: -1 })).toBe("public, s-maxage=0, stale-while-revalidate=0");
});

test("only a successful read is shareable", () => {
  expect(cacheControlFor("GET", 200, LISTINGS_CACHE)).toMatch(/^public, s-maxage=10/);
  expect(cacheControlFor("HEAD", 200, LISTINGS_CACHE)).toMatch(/^public/);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) expect(cacheControlFor(method, 200, LISTINGS_CACHE)).toBe(PRIVATE);
  for (const status of [201, 204, 302, 401, 404, 500]) expect(cacheControlFor("GET", status, LISTINGS_CACHE)).toBe(PRIVATE);
});

test("a public route never sees who is asking, so a sign-in token changes nothing", async () => {
  const handler = publicRoute(LISTINGS_CACHE, async (ctx) => ({ keys: Object.keys(ctx).sort() }));
  const anonymous = await handler(get(), none);
  // Not even verified: a made-up token is not an error here, and the answer is the same.
  const signedIn = await handler(get(undefined, { authorization: "Bearer not-a-real-token" }), none);
  expect(await anonymous.json()).toEqual({ keys: ["repos", "req"] });
  expect(await signedIn.json()).toEqual({ keys: ["repos", "req"] });
  expect(signedIn.status).toBe(200);
  expect(signedIn.headers.get("cache-control")).toBe("public, s-maxage=10, stale-while-revalidate=0");
});

test("errors of a public route are never cached", async () => {
  const missing = await publicRoute(LISTINGS_CACHE, async () => {
    throw new DomainError("not_found", "Gone.");
  })(get(), none);
  expect([missing.status, missing.headers.get("cache-control")]).toEqual([404, PRIVATE]);
});

test("everything else is private: no browser or CDN keeps it", async () => {
  const res = await route(async () => ({ phone: "+919876543210" }))(get(), none);
  expect(res.headers.get("cache-control")).toBe(PRIVATE);
  const denied = await route(async () => {
    throw new DomainError("forbidden", "No.");
  })(get(), none);
  expect([denied.status, denied.headers.get("cache-control")]).toEqual([403, PRIVATE]);
});

test("the listing routes: lists and ratings are shared, a listing's detail is not", async () => {
  seed({ users: [makeUser("o1", true)], properties: [makeProperty({ id: "p1", ownerId: "o1" })] });
  const params = { params: Promise.resolve({ id: "p1" }) };
  const found = await search(get("https://easystay.test/api/properties?city=Hyderabad"), none);
  expect(((await found.json()) as { total: number }).total).toBe(1);
  expect(found.headers.get("cache-control")).toBe(publicCacheControl(LISTINGS_CACHE));
  expect((await featured(get("https://easystay.test/api/properties/featured?city=Hyderabad"), none)).headers.get("cache-control")).toBe(publicCacheControl(LISTINGS_CACHE));
  expect((await home(get("https://easystay.test/api/home?city=Hyderabad"), none)).headers.get("cache-control")).toBe(publicCacheControl(LISTINGS_CACHE));
  expect((await similar(get("https://easystay.test/api/properties/similar?id=p1&city=Hyderabad&locality=x"), none)).headers.get("cache-control")).toBe(publicCacheControl(LISTINGS_CACHE));
  expect((await ratings(get(), params)).headers.get("cache-control")).toBe(publicCacheControl(RATINGS_CACHE));
  // The safety badge is the same for everyone (and null once hidden), so it is shared like the lists.
  expect((await safety(get(), params)).headers.get("cache-control")).toBe(publicCacheControl(LISTINGS_CACHE));
  // The owner sees more than a visitor on the detail, so it must never be shared.
  expect((await detail(get(), params)).headers.get("cache-control")).toBe(PRIVATE);
  const gone = await ratings(get(), { params: Promise.resolve({ id: "nope" }) });
  expect([gone.status, gone.headers.get("cache-control")]).toEqual([404, PRIVATE]);
});
