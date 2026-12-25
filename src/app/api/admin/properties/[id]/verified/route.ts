import { readJson, requireAuth, route } from "@/lib/server/http";
import { setVerified } from "@/lib/server/services/ops/verification";

/** Body: { verified: boolean, note? } The green "Verified by EasyStay" tick. */
export const PUT = route<{ id: string }>(async (ctx, { id }) => setVerified(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
