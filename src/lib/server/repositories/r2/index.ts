/**
 * Cloudflare R2 media storage (S3-compatible API).
 *
 * Env:
 *   R2_ACCOUNT_ID          Cloudflare account id (endpoint host)
 *   R2_ACCESS_KEY_ID       R2 API token access key
 *   R2_SECRET_ACCESS_KEY   R2 API token secret
 *   R2_BUCKET              bucket name
 *   R2_PUBLIC_URL          public base URL: custom domain or https://pub-<id>.r2.dev
 *   R2_ENDPOINT            optional endpoint override (S3-compatible local server)
 *
 * Browsers upload directly with presigned PUT URLs, so photos never pass
 * through the app server. The bucket needs a CORS rule allowing PUT from the
 * app's origins (see README).
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FileStorage } from "../types";
import { r2PublicUrl, r2Settings, type R2Options, type R2Settings } from "./config";

export { r2Configured } from "./config";

const PRESIGN_SECONDS = 300;
/** A request to R2 that can't connect, or gets no answer, fails after this: it must not hold a function until it is killed. */
export const R2_TIMEOUT_MS = 10_000;

export function r2ClientConfig(s: R2Settings): S3ClientConfig {
  return {
    region: "auto",
    endpoint: s.endpoint,
    forcePathStyle: s.forcePathStyle,
    credentials: s.credentials,
    requestHandler: { requestTimeout: R2_TIMEOUT_MS, connectionTimeout: R2_TIMEOUT_MS },
  };
}

/** `private: true` is for KYC / NOC documents: see `R2Options`. */
export function createR2FileStorage(opts: R2Options = {}): FileStorage {
  const settings = r2Settings(opts);
  const { bucket, cacheControl: CACHE_CONTROL } = settings;
  const client = new S3Client(r2ClientConfig(settings));

  const publicUrl = (path: string) => r2PublicUrl(settings, path);

  return {
    publicUrl,

    async upload(path, data, contentType) {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: path, Body: data, ContentType: contentType, CacheControl: CACHE_CONTROL }),
      );
      return { path, url: publicUrl(path) };
    },

    async presignUpload(path, contentType, size) {
      // With a size, Content-Length is part of what is signed: R2 refuses a PUT of any other
      // length, so the URL can't be used to store more than the server approved. The browser sets
      // that header itself from the file (a script can't), so it is not among `headers` below.
      const sized = typeof size === "number" && Number.isSafeInteger(size) && size > 0;
      const uploadUrl = await getSignedUrl(
        client,
        new PutObjectCommand({ Bucket: bucket, Key: path, ContentType: contentType, CacheControl: CACHE_CONTROL, ...(sized ? { ContentLength: size } : {}) }),
        { expiresIn: PRESIGN_SECONDS, signableHeaders: new Set(["content-type", "cache-control", ...(sized ? ["content-length"] : [])]) },
      );
      return {
        uploadUrl,
        method: "PUT",
        headers: { "Content-Type": contentType, "Cache-Control": CACHE_CONTROL },
        path,
        url: publicUrl(path),
        expiresIn: PRESIGN_SECONDS,
      };
    },

    async signedUrl(path, expiresIn) {
      return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: path }), { expiresIn });
    },

    async stat(path) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: path }));
        return { size: head.ContentLength ?? 0, contentType: head.ContentType ?? null };
      } catch (err) {
        if (err instanceof S3ServiceException && (err.$metadata.httpStatusCode === 404 || err.name === "NotFound")) return null;
        throw err;
      }
    },

    async delete(path) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: path }));
    },
  };
}
