import { requireAuth, route } from "@/lib/server/http";
import { tenantDocFile } from "@/lib/server/services/worker-files";

/** A tenant document's picture: never on a public address, served only to who the Worker allows. */
export const GET = route(async (ctx) => tenantDocFile(requireAuth(ctx), new URL(ctx.req.url).searchParams.get("key") ?? ""));
