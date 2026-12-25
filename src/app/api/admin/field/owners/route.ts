import { readJson, requireAuth, route } from "@/lib/server/http";
import { createFieldOwner } from "@/lib/server/services/ops/field";

/** Body: { name, phone, whatsapp?, email?, address?, note? } */
export const POST = route(async (ctx) => createFieldOwner(ctx.repos, requireAuth(ctx), await readJson(ctx.req)));
