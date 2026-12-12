import { requireAuth, route } from "@/lib/server/http";
import { platformOverview } from "@/lib/server/services/ops/overview";

/** GET /api/admin/overview[?fresh=1]: EasyStay-wide counts, cached for five minutes. */
export const GET = route(async (ctx) =>
  platformOverview(ctx.repos, requireAuth(ctx), { fresh: new URL(ctx.req.url).searchParams.get("fresh") === "1" }),
);
