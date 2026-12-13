import { NextResponse } from "next/server";
import { cacheEnabled, expireTags } from "@/lib/server/cache";
import { AT_HEADER, checkCacheSync, SIGNATURE_HEADER } from "@/lib/server/cache-sync";

const noStore = { "Cache-Control": "private, no-store" };

/**
 * Called by the `cacheSync` Cloud Function after a Firestore write: expires the cache tags that
 * write changed (see src/lib/server/cache.ts). Signed with CACHE_SYNC_SECRET.
 */
export async function POST(req: Request) {
  const secret = process.env.CACHE_SYNC_SECRET?.trim();
  if (!secret) return NextResponse.json({ error: "cache sync is not configured" }, { status: 503, headers: noStore });

  const check = checkCacheSync(secret, req.headers.get(AT_HEADER), req.headers.get(SIGNATURE_HEADER), await req.text());
  if (!check.ok) {
    console.warn(`[cache] invalidate refused: ${check.reason}`);
    return NextResponse.json({ error: check.reason }, { status: check.status, headers: noStore });
  }
  expireTags(check.tags);
  return NextResponse.json({ expired: cacheEnabled() ? check.tags.length : 0 }, { headers: noStore });
}
