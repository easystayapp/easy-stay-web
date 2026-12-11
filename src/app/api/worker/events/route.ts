import { readJson, requireAuth, route } from "@/lib/server/http";
import { relayEvent } from "@/lib/server/services/events";

/** The browser reports a change it already saved in Firestore; the server passes it to the Worker. */
export const POST = route(async (ctx) => relayEvent(requireAuth(ctx), await readJson(ctx.req)));
