import { DomainError } from "@/lib/domain/errors";
import { readJson, requireAuth, route } from "@/lib/server/http";
import { addFieldRooms, deleteFieldFloor } from "@/lib/server/services/ops/field-buildings";

/** Adds rooms to a floor. Body: { floor, first, count, type, sharing, rent, deposit?, freeBeds?, verified? } */
export const POST = route<{ id: string }>(async (ctx, { id }) => addFieldRooms(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
/** Removes a whole floor: ?floor=1 */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => {
  const raw = new URL(ctx.req.url).searchParams.get("floor");
  const floor = raw === null || raw === "" ? NaN : Number(raw);
  if (!Number.isInteger(floor)) throw new DomainError("invalid_input", "Choose the floor to remove.");
  return deleteFieldFloor(ctx.repos, requireAuth(ctx), id, floor);
});
