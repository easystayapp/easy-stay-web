import { readJson, requireAuth, route } from "@/lib/server/http";
import { deleteAdminListing, getAdminListingEdit, updateAdminListing } from "@/lib/server/services/ops/admin-listing-edit";

export const GET = route<{ id: string }>(async (ctx, { id }) => getAdminListingEdit(ctx.repos, requireAuth(ctx), id));
/** Body: { input, note? } */
export const PUT = route<{ id: string }>(async (ctx, { id }) => updateAdminListing(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
/** Body: { reason } */
export const DELETE = route<{ id: string }>(async (ctx, { id }) => deleteAdminListing(ctx.repos, requireAuth(ctx), id, await readJson(ctx.req)));
