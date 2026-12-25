import { requireAuth, route } from "@/lib/server/http";
import { removeAdmin } from "@/lib/server/services/ops/admin-team";

export const DELETE = route<{ uid: string }>(async (ctx, { uid }) => removeAdmin(ctx.repos, requireAuth(ctx), uid));
