import { requireAuth, route } from "@/lib/server/http";
import { listInbox, sendEnquiry } from "@/lib/server/services/ops/enquiries";

const q = (ctx: { req: Request }) => new URL(ctx.req.url).searchParams;

// New enquiries are off: contact is call or WhatsApp, as in the app (spec §12).
export const POST = route(async (ctx) => {
  requireAuth(ctx);
  return sendEnquiry();
});

/** ?as=owner|seeker&status=&after=<lastMessageAt cursor> */
export const GET = route(async (ctx) =>
  listInbox(ctx.repos, requireAuth(ctx), { as: q(ctx).get("as"), status: q(ctx).get("status") ?? undefined, after: q(ctx).get("after") }),
);
