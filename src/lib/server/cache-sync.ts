/**
 * The signed request the `cacheSync` Cloud Function sends to POST /api/cache/invalidate.
 *
 *   x-cache-sync-at:         send time, Unix ms
 *   x-cache-sync-signature:  hex HMAC-SHA256 of `${at}.${body}` with CACHE_SYNC_SECRET
 *   body:                    {"tags":["listings:any","listings:city:pune","listing:abc",…]}
 *
 * The tags are checked against `TAG_PATTERN` (./cache.ts), and one unknown tag refuses the whole
 * request. `listings` alone (every city's lists) is still accepted: a function deployed before
 * the city tags sends it, and a newer one falls back to it when this site answers 400.
 *
 * A request older than five minutes is refused, so a captured one can't be replayed for long
 * (and replaying one only expires cache entries early anyway).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { isCacheTag } from "./cache";

export const AT_HEADER = "x-cache-sync-at";
export const SIGNATURE_HEADER = "x-cache-sync-signature";
export const MAX_AGE_MS = 5 * 60_000;
export const MAX_TAGS = 100;
export const MAX_BODY = 16_384;

export function signCacheSync(secret: string, at: number, body: string): string {
  return createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
}

export type CacheSyncCheck = { ok: true; tags: string[] } | { ok: false; status: 400 | 401 | 413; reason: string };

/** Checks a request's signature, age and tags. Pure: the caller reads the headers and body. */
export function checkCacheSync(
  secret: string,
  at: string | null,
  signature: string | null,
  body: string,
  now = Date.now(),
): CacheSyncCheck {
  if (body.length > MAX_BODY) return { ok: false, status: 413, reason: "body too large" };
  const sentAt = Number(at);
  if (!at || !Number.isSafeInteger(sentAt) || Math.abs(now - sentAt) > MAX_AGE_MS) {
    return { ok: false, status: 401, reason: "missing or stale timestamp" };
  }
  const want = Buffer.from(signCacheSync(secret, sentAt, body), "hex");
  const got = Buffer.from(/^[0-9a-f]{64}$/i.test(signature ?? "") ? signature! : "", "hex");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, status: 401, reason: "bad signature" };

  let tags: unknown;
  try {
    tags = (JSON.parse(body) as { tags?: unknown }).tags;
  } catch {
    return { ok: false, status: 400, reason: "body is not JSON" };
  }
  if (!Array.isArray(tags) || !tags.length || tags.length > MAX_TAGS || !tags.every(isCacheTag)) {
    return { ok: false, status: 400, reason: "tags must be 1–100 known cache tags" };
  }
  return { ok: true, tags: [...new Set(tags)] };
}
