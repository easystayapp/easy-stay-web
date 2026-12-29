/**
 * Cloudflare R2 settings, read from the environment. No AWS SDK here: the adapter registry and
 * every listing read (public photo URLs) use this, and must not pull the SDK into routes that
 * never touch a file. The SDK is loaded by ./index.ts, on the first file operation.
 */

export const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** Bucket name; R2_BUCKET_NAME (Cloudflare's guide) is accepted as an alias. */
const bucketName = () => process.env.R2_BUCKET || process.env.R2_BUCKET_NAME;

function required(name: string): string {
  const v = name === "R2_BUCKET" ? bucketName() : process.env[name];
  if (!v) throw new Error(`${name} is not set. Configure Cloudflare R2 in .env.local (see .env.example).`);
  return v;
}

export function r2Configured(): boolean {
  return !!(bucketName() && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY);
}

export interface R2Options {
  /**
   * For KYC / NOC documents (folder `owners-kyc-docs/` of the same bucket): the app never builds
   * a public URL for them, sends no-store caching, and reads them only through short-lived signed URLs.
   */
  private?: boolean;
}

export interface R2Settings {
  isPrivate: boolean;
  bucket: string;
  /** No trailing slash; "" for private storage. */
  publicBase: string;
  cacheControl: string;
  endpoint: string;
  forcePathStyle: boolean;
  credentials: { accessKeyId: string; secretAccessKey: string };
}

/** Everything the adapter needs, or an error naming the first setting that is missing. */
export function r2Settings(opts: R2Options = {}): R2Settings {
  const isPrivate = !!opts.private;
  return {
    isPrivate,
    bucket: required("R2_BUCKET"),
    publicBase: isPrivate ? "" : required("R2_PUBLIC_URL").replace(/\/+$/, ""),
    cacheControl: isPrivate ? "private, no-store" : PUBLIC_CACHE_CONTROL,
    endpoint: process.env.R2_ENDPOINT || `https://${required("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    forcePathStyle: !!process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    },
  };
}

/** Public URL of a stored object ("" for private storage, which has none). */
export function r2PublicUrl(s: Pick<R2Settings, "isPrivate" | "publicBase">, path: string): string {
  return s.isPrivate ? "" : `${s.publicBase}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
