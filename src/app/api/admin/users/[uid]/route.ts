import { requireAuth, route } from "@/lib/server/http";
import { userDetail } from "@/lib/server/services/ops/people";

/** One person: role, free premium, plan, owner request, listings and payments. */
export const GET = route<{ uid: string }>(async (ctx, { uid }) => userDetail(ctx.repos, requireAuth(ctx), uid));
