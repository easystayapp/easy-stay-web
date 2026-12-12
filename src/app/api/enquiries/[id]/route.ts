import { requireAuth, route } from "@/lib/server/http";
import { act, getThread } from "@/lib/server/services/ops/enquiries";

export const GET = route<{ id: string }>(async (ctx, { id }) => getThread(ctx.repos, requireAuth(ctx), id));

// Visit and status changes are off: contact is call or WhatsApp, as in the app (spec §12).
export const POST = route<{ id: string }>(async (ctx) => {
  requireAuth(ctx);
  return act();
});
