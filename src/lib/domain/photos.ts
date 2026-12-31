/**
 * Which photos Next's image optimizer may resize: the listing and property photos in our own
 * bucket, and the bundled demo ones. Shared by next.config.ts (what the optimizer accepts) and
 * <Photo> (what is sent to it), so the two can't disagree.
 */

/** The folder of public photos. The bucket's others hold ID documents, payment screenshots and tenants' pictures: never resized, never kept in the optimizer's cache. */
const FOLDER = "/properties/";

/** Where resizable photos live, from the bucket's public address (R2_PUBLIC_URL); null when that isn't set or isn't an address. */
export function photoRoot(publicUrl: string | undefined): URL | null {
  try {
    const u = new URL(publicUrl ?? "");
    return u.protocol === "https:" ? new URL(`${u.pathname.replace(/\/+$/, "")}${FOLDER}`, u.origin) : null;
  } catch {
    return null;
  }
}

/** Whether the optimizer takes this photo. Any other (an older host, a preview of a file being uploaded) is shown as it is. */
export function canResize(src: string, root: string | undefined): boolean {
  if (/[?#]|\.\./.test(src)) return false;
  return src.startsWith("/demo/photos/") || (!!root && src.startsWith(root));
}
