import { requireAuth, route } from "@/lib/server/http";
import { searchUsers } from "@/lib/server/services/ops/people";

/** GET /api/admin/users?q=<id, email, mobile number or exact name> */
export const GET = route(async (ctx) => searchUsers(ctx.repos, requireAuth(ctx), new URL(ctx.req.url).searchParams.get("q")));
