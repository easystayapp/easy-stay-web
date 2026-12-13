import { readJson, requireAuth, route } from "@/lib/server/http";
import { setTrialEnd } from "@/lib/server/services/ops/people";

/** Body: { trialEndsAt: epoch ms } */
export const PUT = route<{ uid: string }>(async (ctx, { uid }) => setTrialEnd(ctx.repos, requireAuth(ctx), uid, await readJson(ctx.req)));
