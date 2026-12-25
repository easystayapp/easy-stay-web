import { readJson, requireAuth, route } from "@/lib/server/http";
import { createFieldBuilding } from "@/lib/server/services/ops/field-buildings";

/** Registers a property with rooms for an owner. Body: { ownerId, kind: "PG" | "FLATS", input } */
export const POST = route(async (ctx) => createFieldBuilding(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
