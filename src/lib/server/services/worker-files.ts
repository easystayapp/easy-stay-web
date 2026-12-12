/**
 * Files the EasyStay Worker keeps for property management: move-in / move-out photos, meter
 * photos and tenant documents. The Worker stores them in each uploader's own folder and decides
 * who may open a document; it allows no browser calls, so the server passes these through with the
 * caller's own ID token and adds nothing of its own.
 */
import { DomainError } from "@/lib/domain/errors";
import type { AuthUser } from "../auth";
import { workerUrl } from "./events";
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from "./media";

/**
 * Worker folders the browser uploads to (each has one folder per user): the Manage dashboard's
 * stay photos, meter photos, tenant documents and food photos ("properties", the owner's own photo
 * folder), and a tenant's payment screenshots and complaint photos from My Stay.
 */
const FOLDERS = new Set(["stays", "meters", "docs", "properties", "payments", "complaints"]);
const offline = () => new DomainError("conflict", "Couldn’t reach EasyStay. Check your connection and try again.");

/** Uploads one picture into the caller's own folder. Returns its address and storage key. */
export async function uploadToWorker(auth: AuthUser, folder: string, file: File): Promise<{ url: string; key: string }> {
  if (!FOLDERS.has(folder)) throw new DomainError("invalid_input", "Unknown folder.");
  if (!PHOTO_TYPES[file.type]) throw new DomainError("invalid_input", "Pictures must be JPG, PNG or WebP.");
  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) throw new DomainError("invalid_input", "Each picture must be under 5 MB.");
  const base = workerUrl();
  if (!base) throw offline();
  let res: Response;
  try {
    res = await fetch(`${base}/upload?folder=${folder}/${encodeURIComponent(auth.uid)}`, {
      method: "PUT",
      headers: { "Content-Type": file.type, Authorization: `Bearer ${auth.idToken}` },
      body: await file.arrayBuffer(),
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch {
    throw offline();
  }
  const data = (await res.json().catch(() => null)) as { url?: unknown; key?: unknown } | null;
  if (!res.ok || typeof data?.url !== "string" || typeof data.key !== "string") {
    console.warn(`[worker] upload to ${folder} → ${res.status}`);
    throw new DomainError("conflict", "The upload didn’t go through. Please try again.");
  }
  return { url: data.url, key: data.key };
}

/** A tenant document, for the owner or a working caretaker: the Worker checks who is asking. */
export async function tenantDocFile(auth: AuthUser, key: string): Promise<Response> {
  if (!/^docs\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9-]{1,64}\.(jpg|png|webp)$/.test(key)) throw new DomainError("not_found", "Document not found.");
  const base = workerUrl();
  if (!base) throw offline();
  let res: Response;
  try {
    res = await fetch(`${base}/${key}`, { headers: { Authorization: `Bearer ${auth.idToken}` }, signal: AbortSignal.timeout(30_000), cache: "no-store" });
  } catch {
    throw offline();
  }
  if (!res.ok) throw new DomainError("not_found", "Document not found.");
  return new Response(res.body, { headers: { "Content-Type": res.headers.get("Content-Type") ?? "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
