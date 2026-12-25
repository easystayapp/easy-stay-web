import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteFieldRoom, updateFieldRoom } from "@/lib/server/services/ops/field-buildings";

/** Body: any of { number, floor, sharing, rent, deposit, freeBeds } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateFieldRoom(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteFieldRoom(ctx.repos, requireAuth(ctx), id));
