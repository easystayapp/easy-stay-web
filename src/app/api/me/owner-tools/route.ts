import { readJson, requireAuth, route } from "@/lib/server/http";
import { disableOwnerTools, requestOwnerAccess } from "@/lib/server/services/users";

/**
 * Asks to become an owner (name, mobile, property address). Also edits the
 * details while waiting, and turns owner tools back on for approved owners.
 */
export const POST = route(async (ctx) => requestOwnerAccess(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));

export const DELETE = route(async (ctx) => disableOwnerTools(ctx.repos, requireAuth(ctx)));
