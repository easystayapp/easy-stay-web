import { requireAuth, route } from "@/lib/server/http";
import { listUsers } from "@/lib/server/services/ops/directory";
import { searchUsers } from "@/lib/server/services/ops/people";

/**
 * GET /api/admin/users                every account (up to 2,000), for the All users table
 * GET /api/admin/users?q=<id, email, mobile number or exact name>   exact lookup across all accounts
 */
export const GET = route(async (ctx) => {
  const q = new URL(ctx.req.url).searchParams.get("q");
  return q === null ? listUsers(ctx.repos, requireAuth(ctx)) : searchUsers(ctx.repos, requireAuth(ctx), q);
});
