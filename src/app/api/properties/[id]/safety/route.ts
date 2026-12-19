import { LISTINGS_CACHE, publicRoute } from "@/lib/server/http";
import { getSafety } from "@/lib/server/services/ops/verification";

/**
 * Public safety badge: health score (if published) and NOC states. The same for every caller (it
 * comes from the shared `safety` cache entry, and a hidden badge is null for everyone), so the CDN
 * may keep it like the listing lists: 10 seconds, never stale, so a hidden badge goes within 10 s.
 */
export const GET = publicRoute<{ id: string }>(LISTINGS_CACHE, async (ctx, { id }) => ({ safety: await getSafety(ctx.repos, id) }));
