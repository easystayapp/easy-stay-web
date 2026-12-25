import { readJson, requireAuth, route } from "@/lib/server/http";
import { setAdminFeatured } from "@/lib/server/services/ops/admin-listing-edit";

/** Super admin only. Body: { days: 7 | 14 | 30 | 0, note? } */
export const POST = route<{ id: string }>(async (ctx, { id }) => setAdminFeatured(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
