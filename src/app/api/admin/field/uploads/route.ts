import { DomainError } from "@/lib/domain/errors";
import { requireAuth, route } from "@/lib/server/http";
import { uploadFieldPhoto } from "@/lib/server/services/ops/field";

/** Multipart: `file` and `ownerId`. Only when storage can't issue direct upload URLs. */
export const POST = route(async (ctx) => {
  const auth = requireAuth(ctx);
  const form = await ctx.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new DomainError("invalid_input", "Choose a photo to upload.");
  return uploadFieldPhoto(ctx.repos, auth, form?.get("ownerId"), file);
});
