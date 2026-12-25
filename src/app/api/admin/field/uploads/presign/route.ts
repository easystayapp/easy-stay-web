import { readJson, requireAuth, route } from "@/lib/server/http";
import { createFieldUploadTicket } from "@/lib/server/services/ops/field";

/** Body: { ownerId, contentType, size }. A presigned PUT URL, or `mode: "server"` to fall back to POST /api/admin/field/uploads. */
export const POST = route(async (ctx) => createFieldUploadTicket(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
