import { readJson, requireAuth, route } from "@/lib/server/http";
import { saveSitePage } from "@/lib/server/services/ops/site-content";

/** Body: { title, intro, sections } */
export const PUT = route<{ slug: string }>(async (ctx, { slug }) => saveSitePage(ctx.repos, requireAuth(ctx), slug, await readJson(ctx.req)));
