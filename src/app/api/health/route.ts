/**
 * Deployment diagnostics. To anyone, it says only that the server answers: `{ ok: true }`.
 * With the right token (header `x-health-token: <HEALTH_TOKEN>`, or `?token=` for a browser) it
 * gives the full report: which settings are present (never their values), the credential
 * "shape", the commit, region and Node version, and one Firestore read with its error code,
 * a hint and the error text. Without HEALTH_TOKEN set, nobody gets the full report. Failures are
 * always logged server-side.
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";

const HEADERS = { "cache-control": "no-store", "x-robots-tag": "noindex" };

/** Whether the caller sent HEALTH_TOKEN. Compared in constant time, on digests, so neither a byte nor the length leaks. */
function tokenMatches(req: Request): boolean {
  const want = process.env.HEALTH_TOKEN?.trim();
  if (!want) return false;
  // A header keeps the token out of access logs and browser history; the query still works.
  const got = (req.headers.get("x-health-token") ?? new URL(req.url).searchParams.get("token") ?? "").trim();
  if (!got) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(got), digest(want));
}

const has = (k: string) => !!process.env[k]?.trim();

function serviceAccountShape() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return "missing";
  try {
    const j = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    return j.client_email && j.private_key?.includes("BEGIN PRIVATE KEY") ? "ok" : "parsed, but missing client_email/private_key";
  } catch {
    return "present but not valid base64/JSON";
  }
}

function privateKeyShape() {
  const k = process.env.FIREBASE_PRIVATE_KEY;
  if (!k) return "missing";
  return [
    k.trim().startsWith('"') ? "wrapped in quotes" : "no quotes",
    k.includes("BEGIN PRIVATE KEY") ? "has BEGIN line" : "NO BEGIN line",
    k.includes("\\n") ? "escaped \\n" : k.includes("\n") ? "real newlines" : "no newlines",
  ].join(", ");
}

/** gRPC status codes Firestore uses, mapped to what to fix. */
const HINT: Record<string, string> = {
  "16": "UNAUTHENTICATED: the service-account key is wrong, revoked or rotated.",
  "7": "PERMISSION_DENIED: the service account lacks Firestore access, or the project id is wrong.",
  "5": "NOT_FOUND: no Firestore database in this project.",
  "14": "UNAVAILABLE: network problem reaching Firestore.",
};

export async function GET(req: Request) {
  // Everything below tells an attacker about the deployment, and costs a database read: token only.
  if (!tokenMatches(req)) return Response.json({ ok: true }, { headers: HEADERS });
  const report: Record<string, unknown> = {
    ok: true,
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
    region: process.env.VERCEL_REGION ?? null,
    node: process.version,
    env: Object.fromEntries(
      ["DATA_BACKEND", "FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "GOOGLE_APPLICATION_CREDENTIALS", "STORAGE_BACKEND", "R2_BUCKET", "NEXT_PUBLIC_SITE_URL"].map((k) => [k, has(k)]),
    ),
    dataBackend: process.env.DATA_BACKEND ?? "(default firestore)",
    projectIdsMatch:
      !process.env.FIREBASE_PROJECT_ID || !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
        ? null
        : process.env.FIREBASE_PROJECT_ID === process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    FIREBASE_SERVICE_ACCOUNT: serviceAccountShape(),
    FIREBASE_PRIVATE_KEY: privateKeyShape(),
  };
  try {
    await import("firebase-admin/auth");
    report.authModule = "ok";
  } catch (err) {
    console.error("[health] firebase-admin/auth failed to load", err);
    const e = err as Error & { code?: unknown };
    report.authModule = { status: "FAILED", code: e.code == null ? null : String(e.code), message: String(e.message).slice(0, 400) };
  }
  try {
    const { adminDb } = await import("@/lib/server/firebase-admin");
    const snap = await adminDb().collection("cities").limit(1).get();
    report.firestore = `ok (${snap.size} city read)`;
  } catch (err) {
    const e = err as Error & { code?: unknown };
    report.firestore = "FAILED";
    console.error("[health] Firestore check failed", err);
    const code = e.code == null ? null : String(e.code);
    report.error = {
      name: e.name,
      code,
      hint: (code && HINT[code]) || (/credential|private key|PEM|DECODER/i.test(String(e.message)) ? "Credential could not be parsed or loaded." : "See the server log."),
      message: String(e.message).slice(0, 400),
    };
  }
  return Response.json(report, { headers: HEADERS });
}
