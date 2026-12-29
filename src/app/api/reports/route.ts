import { readJson, requireAuth, route } from "@/lib/server/http";
import { enforceUserLimit } from "@/lib/server/rate-limit";
import { fileCase } from "@/lib/server/services/ops/cases";

/** Body: { kind?: report|grievance, targetType, targetId, reason, details? }. A set number a person a day. */
export const POST = route(async (ctx) => {
  const auth = requireAuth(ctx);
  await enforceUserLimit(ctx.repos, auth.uid, "reports");
  return fileCase(ctx.repos, auth, await readJson(ctx.req));
});
