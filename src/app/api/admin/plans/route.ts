import { readJson, requireAuth, route } from "@/lib/server/http";
import { adminPlanCatalog, createPlan } from "@/lib/server/services/plan-catalog";

/** The plan catalog (features and plans) straight from the database, with who changed it last. */
export const GET = route(async (ctx) => adminPlanCatalog(ctx.repos, requireAuth(ctx)));

/** Body: { name, access: "PREMIUM" | "MULTI", price, was (null for no offer), featureIds, offered } */
export const POST = route(async (ctx) => createPlan(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
