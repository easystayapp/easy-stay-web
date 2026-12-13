import { createHmac } from "node:crypto";

/** Hex HMAC-SHA256 of `${at}.${body}`, as POST /api/cache/invalidate checks it (src/lib/server/cache-sync.ts). */
export function signCacheSync(secret: string, at: number, body: string): string {
  return createHmac("sha256", secret).update(`${at}.${body}`).digest("hex");
}
