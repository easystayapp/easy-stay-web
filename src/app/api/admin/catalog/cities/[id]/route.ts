import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteCity, saveCity } from "@/lib/server/services/ops/cities";

export const PUT = route<{ id: string }>(async (ctx, { id }) => saveCity(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteCity(ctx.repos, requireAuth(ctx), id));
