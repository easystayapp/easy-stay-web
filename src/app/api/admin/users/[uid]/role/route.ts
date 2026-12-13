import { readJson, requireAuth, route } from "@/lib/server/http";
import { setUserRole } from "@/lib/server/services/ops/people";

/** Body: { role: "blocked" | "owner" | "pending" } */
export const POST = route<{ uid: string }>(async (ctx, { uid }) => setUserRole(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
