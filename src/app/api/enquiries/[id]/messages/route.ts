import { requireAuth, route } from "@/lib/server/http";
import { listMessages, postMessage } from "@/lib/server/services/ops/enquiries";

const q = (ctx: { req: Request }) => new URL(ctx.req.url).searchParams;

export const GET = route<{ id: string }>(async (ctx, { id }) => listMessages(ctx.repos, requireAuth(ctx), id, q(ctx).get("before")));

// Replies are off: contact is call or WhatsApp, as in the app (spec §12).
export const POST = route<{ id: string }>(async (ctx) => {
  requireAuth(ctx);
  return postMessage();
});
