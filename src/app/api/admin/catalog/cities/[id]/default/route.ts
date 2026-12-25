import { requireAuth, route } from "@/lib/server/http";
import { setDefaultCity } from "@/lib/server/services/ops/cities";

export const POST = route<{ id: string }>(async (ctx, { id }) => setDefaultCity(ctx.repos, requireAuth(ctx), id));
