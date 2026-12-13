import type { RatingInput } from "@/types/api";
import { RATINGS_CACHE, publicRoute, readJson, requireAuth, route } from "@/lib/server/http";
import { listRatings, upsertRating } from "@/lib/server/services/engagement";

type P = { id: string };

/** A listing's ratings: public (as `reviews` is in the shared rules), the same for every caller. */
export const GET = publicRoute<P>(RATINGS_CACHE, async (ctx, { id }) => listRatings(ctx.repos, id));

/** Creates or edits the caller's single rating for this property. */
export const PUT = route<P>(async (ctx, { id }) =>
  upsertRating(ctx.repos, requireAuth(ctx), id, await readJson<RatingInput>(ctx.req)),
);
