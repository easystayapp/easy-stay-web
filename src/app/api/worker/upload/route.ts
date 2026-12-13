import { DomainError } from "@/lib/domain/errors";
import { requireAuth, route } from "@/lib/server/http";
import { uploadToWorker } from "@/lib/server/services/worker-files";

/** A stay photo, meter photo or tenant document, passed to the Worker with the caller's own sign-in. */
export const POST = route(async (ctx) => {
  const auth = requireAuth(ctx);
  const form = await ctx.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new DomainError("invalid_input", "Choose a picture to upload.");
  return uploadToWorker(auth, new URL(ctx.req.url).searchParams.get("folder") ?? "", file);
});
