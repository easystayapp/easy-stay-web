/** The response headers next.config.ts sets on every path (and how they sit with src/proxy.ts on the admin host). */
import { expect, test } from "vitest";
import nextConfig from "../../../next.config";

type Rule = { source: string; has?: { type: string; value?: string }[]; headers: { key: string; value: string }[] };

/** What a request gets, as Next applies the rules: in order, a later rule replacing an earlier one's header. */
async function headersFor(path: string, host: string): Promise<Record<string, string>> {
  const rules = (await nextConfig.headers!()) as Rule[];
  const out: Record<string, string> = {};
  for (const r of rules) {
    const prefix = r.source.replace(/\/:path\*$/, "");
    // "/(pattern)" is a regular expression; the rest are a path, or a path and all under it.
    const onPath = r.source.startsWith("/(") ? new RegExp(`^${r.source}$`).test(path) : r.source.endsWith("/:path*") ? path === prefix || path.startsWith(`${prefix}/`) || prefix === "" : path === r.source;
    const onHost = (r.has ?? []).every((h) => h.type === "host" && new RegExp(`^${h.value}$`).test(host));
    if (onPath && onHost) for (const h of r.headers) out[h.key.toLowerCase()] = h.value;
  }
  return out;
}

const SECURITY = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=(self), geolocation=(self), microphone=(self)",
};

test("every path gets the security headers", async () => {
  for (const path of ["/", "/search", "/properties/sunrise-pg", "/api/properties", "/manage/listings/abc", "/_next/static/chunk.js"]) {
    expect(await headersFor(path, "easystay.in")).toMatchObject(SECURITY);
  }
});

test("no Content-Security-Policy yet: it needs its own pass over every script and image source", async () => {
  expect(await headersFor("/", "easystay.in")).not.toHaveProperty("content-security-policy");
});

test("private pages are still kept out of search engines", async () => {
  for (const path of ["/manage/rent", "/my-listings/x", "/profile/settings", "/saved", "/notifications", "/owner/setup", "/login", "/welcome", "/search"]) {
    expect(await headersFor(path, "easystay.in")).toMatchObject({ ...SECURITY, "x-robots-tag": "noindex, nofollow" });
  }
  expect(await headersFor("/", "easystay.in")).not.toHaveProperty("x-robots-tag");
});

test("the admin host keeps its stricter referrer policy, whichever of config and proxy is applied last", async () => {
  for (const host of ["admin.easystay.in", "uat.admin.easystay.in", "admin.localhost"]) {
    expect(await headersFor("/cases", host)).toMatchObject({ ...SECURITY, "referrer-policy": "no-referrer" });
    expect(await headersFor("/_next/static/chunk.js", host)).toMatchObject({ "referrer-policy": "no-referrer" });
  }
  expect((await headersFor("/", "administrator.example"))["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});

test("the testing site is kept out of search engines, the real one is not", async () => {
  for (const host of ["uat.easystay.in", "uat.admin.easystay.in"]) {
    for (const path of ["/", "/properties/sunrise-pg"]) expect(await headersFor(path, host)).toMatchObject({ "x-robots-tag": "noindex, nofollow" });
  }
  for (const host of ["easystay.in", "www.easystay.in", "uateasystay.in"]) expect(await headersFor("/", host)).not.toHaveProperty("x-robots-tag");
});

test("only Firebase's sign-in helper may be framed", async () => {
  const helper = await headersFor("/__/auth/iframe", "www.easystay.in");
  expect(helper).not.toHaveProperty("x-frame-options");
  expect(helper).toMatchObject({ "x-content-type-options": "nosniff" });
  for (const path of ["/__/other", "/__/authx", "/login/__/auth/iframe"]) expect(await headersFor(path, "www.easystay.in")).toMatchObject({ "x-frame-options": "DENY" });
});
