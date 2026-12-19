import { DomainError } from "@/lib/domain/errors";
import { OVERVIEW_RANGES, parseOverviewRange } from "@/lib/domain/overview";
import { requireAuth, route } from "@/lib/server/http";
import { platformOverview } from "@/lib/server/services/ops/overview";

/** GET /api/admin/overview[?days=7|28|90][&fresh=1]: EasyStay-wide counts for the last `days` days (7 by default), cached for five minutes per range. */
export const GET = route(async (ctx) => {
  const auth = requireAuth(ctx);
  const params = new URL(ctx.req.url).searchParams;
  const days = parseOverviewRange(params.get("days"));
  if (!days) throw new DomainError("invalid_input", `days must be one of ${OVERVIEW_RANGES.join(", ")}.`);
  return platformOverview(ctx.repos, auth, { days, fresh: params.get("fresh") === "1" });
});
