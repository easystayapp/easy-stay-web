"use client";

/**
 * My Stay in the browser: the repository wired to the signed-in person, the Worker relay and the
 * upload of a payment screenshot or complaint photo. Kept apart from the Manage dashboard's
 * context so the public site doesn't load the dashboard to show a tenant their stay.
 */
import { firebaseAuth, firestoreDb } from "@/lib/client/firebase";
import { WorkerError } from "@/lib/manage/repo";
import { type StayRepo, createStayRepo } from "./repo";
import { StayError } from "./stay";

/** A request the Worker answers (checking an invite code, "I've paid"): its JSON, or a WorkerError with its code. */
export async function callWorker(type: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const token = await firebaseAuth().currentUser?.getIdToken();
  if (!token) throw new WorkerError(401, "missing_token");
  let res: Response;
  try {
    res = await fetch("/api/worker/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...payload, type }),
      keepalive: true,
    });
  } catch {
    throw new WorkerError(0, "offline");
  }
  const body = (await res.json().catch(() => null)) as { ok?: boolean; status?: number; error?: unknown; data?: Record<string, unknown> } | null;
  if (res.ok && body?.ok) return body.data ?? {};
  // The Worker's refusal is a code; this site's own (sign-in, a bad request) comes as an object.
  const code = typeof body?.error === "string" ? body.error : res.status === 401 ? "missing_token" : res.status === 400 ? "bad_id" : "error";
  throw new WorkerError(body?.status ?? res.status, code);
}

export const makeStayRepo = (): StayRepo =>
  createStayRepo({
    db: firestoreDb(),
    uid: () => firebaseAuth().currentUser?.uid ?? null,
    now: Date.now,
    call: callWorker,
    // The change is already saved; the Worker is only told so the owner hears about it.
    event: (e) => void callWorker(e.type, { id: e.id }).catch(() => {}),
  });

/** Longest side of a photo sent from the browser: keeps uploads well under the server's body limit. */
const MAX_SIDE = 1600;

/** A phone photo scaled down to 1600 px JPEG; small or unreadable files go as they are. */
async function shrink(file: File): Promise<File> {
  if (file.size < 600_000 || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** Sends one picture to the tenant's own folder at the Worker; returns its link. */
export async function uploadStayFile(folder: "payments" | "complaints", file: File): Promise<string> {
  const token = await firebaseAuth().currentUser?.getIdToken();
  if (!token) throw new StayError("loginRequired");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new StayError("invalid", "Pictures must be JPG, PNG or WebP.");
  const form = new FormData();
  form.append("file", await shrink(file));
  const res = await fetch(`/api/worker/upload?folder=${folder}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
  if (!res?.ok || !body?.url) throw new StayError("network", body?.error?.message ?? "The upload didn’t go through. Check your connection and try again.");
  return body.url;
}
