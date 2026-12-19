import { requireAuth, route } from "@/lib/server/http";
import { platformAttention } from "@/lib/server/services/ops/overview";

/** GET /api/admin/overview/attention[?fresh=1]: only the queue counts the sidebar shows, reused for 30 seconds unless `fresh`. */
export const GET = route(async (ctx) =>
  platformAttention(ctx.repos, requireAuth(ctx), { fresh: new URL(ctx.req.url).searchParams.get("fresh") === "1" }),
);
