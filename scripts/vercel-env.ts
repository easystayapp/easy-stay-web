/**
 * Copies the app's settings from .env.prod.local or .env.local into a
 * linked Vercel project, without printing any secret values.
 *
 *   npm run vercel:env -- --env=prod --dry-run               # list what would be set
 *   npm run vercel:env -- --env=prod                         # Production, from .env.prod.local
 *   npm run vercel:env -- --target=preview --site-url=https://uat.easystay.in   # the testing site, from .env.local
 *   npm run vercel:env -- --env=prod --public-url=https://media.example.com
 *   npm run vercel:env -- --env=prod --site-url=https://easystay.in
 *
 * Needs `npx vercel login` and `npx vercel link` first. Re-run after rotating keys.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isUatHost } from "../src/lib/domain/hosts";
import { loadEnv } from "./lib/env";

const from = loadEnv();

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=");
    return [k, v.join("=") || "true"] as const;
  }),
);
const target = args.get("target") ?? "production";
const dryRun = args.has("dry-run");
const env = process.env;

// Production serves real users and previews are for testing: neither may get the other's keys.
if (target === "production" && from !== "prod" && !args.has("allow-uat")) {
  console.error("Vercel Production takes the production project: add --env=prod. (Only if the testing site is a Vercel project of its own: --allow-uat.)");
  process.exit(1);
}
if (target !== "production" && from === "prod") {
  console.error(`The production keys go to Vercel Production only, not to ${target}.`);
  process.exit(1);
}
// Links, QR codes and the sitemap are made from this address: each site must name its own.
const site = args.get("site-url") ?? env.NEXT_PUBLIC_SITE_URL ?? "";
const uatSite = isUatHost(site.replace(/^https?:\/\//, ""));
if (from === "uat" && target !== "development" && !uatSite) {
  console.error(`The testing site needs its own address${site ? `, not ${site}` : ""}: add --site-url=https://uat.easystay.in`);
  process.exit(1);
}
if (from === "prod" && site && (uatSite || !site.startsWith("https://"))) {
  console.error(`${site} is not production's address: add --site-url=https://easystay.in`);
  process.exit(1);
}

// Serverless hosts have no key file: send it as FIREBASE_SERVICE_ACCOUNT (base64 JSON).
let serviceAccount = env.FIREBASE_SERVICE_ACCOUNT;
let clientEmail = env.FIREBASE_CLIENT_EMAIL;
let privateKey = env.FIREBASE_PRIVATE_KEY;
const keyFile = env.GOOGLE_APPLICATION_CREDENTIALS;
if ((!clientEmail || !privateKey) && keyFile && existsSync(keyFile)) {
  const json = JSON.parse(readFileSync(keyFile, "utf8")) as { client_email?: string; private_key?: string };
  clientEmail = json.client_email;
  privateKey = json.private_key;
}
if (!serviceAccount && clientEmail && privateKey && env.FIREBASE_PROJECT_ID) {
  serviceAccount = Buffer.from(
    JSON.stringify({ type: "service_account", project_id: env.FIREBASE_PROJECT_ID, client_email: clientEmail, private_key: privateKey.replace(/\\n/g, "\n") }),
  ).toString("base64");
}

type Var = [name: string, value: string | undefined, secret: boolean];

// Required: without these the server can't reach Firebase.
const required: Var[] = [
  ["NEXT_PUBLIC_FIREBASE_API_KEY", env.NEXT_PUBLIC_FIREBASE_API_KEY, false],
  ["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, false],
  ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, false],
  ["NEXT_PUBLIC_FIREBASE_APP_ID", env.NEXT_PUBLIC_FIREBASE_APP_ID, false],
  ["DATA_BACKEND", "firestore", false],
  ["FIREBASE_PROJECT_ID", env.FIREBASE_PROJECT_ID, false],
  // One base64 line: immune to quote / line-break mangling when stored on the host.
  ["FIREBASE_SERVICE_ACCOUNT", serviceAccount, true],
];

// Media: all-or-nothing. Without R2, uploads (photos, KYC) don't work in production.
const r2: Var[] = [
  ["STORAGE_BACKEND", "r2", false],
  ["R2_ACCOUNT_ID", env.R2_ACCOUNT_ID, false],
  ["R2_ACCESS_KEY_ID", env.R2_ACCESS_KEY_ID, true],
  ["R2_SECRET_ACCESS_KEY", env.R2_SECRET_ACCESS_KEY, true],
  ["R2_BUCKET", env.R2_BUCKET || env.R2_BUCKET_NAME, false],
  ["R2_PUBLIC_URL", args.get("public-url") ?? env.R2_PUBLIC_URL, false],
];

// Optional: sent only when set.
const optional: Var[] = [
  ["NEXT_PUBLIC_SITE_URL", args.get("site-url") ?? env.NEXT_PUBLIC_SITE_URL, false],
  // A project other than production has no Worker unless it is named here.
  ["EASYSTAY_WORKER_URL", env.EASYSTAY_WORKER_URL, false],
  ["REQUIRE_EMAIL_VERIFICATION", env.REQUIRE_EMAIL_VERIFICATION, false],
  // Shared with the cacheSync Cloud Function: without it POST /api/cache/invalidate answers 503
  // and the site only notices the app's writes when a cache entry's fallback lifetime runs out.
  ["CACHE_SYNC_SECRET", env.CACHE_SYNC_SECRET, true],
];

const missing = required.filter(([, v]) => !v?.trim()).map(([n]) => n);
if (missing.length) {
  console.error(`Missing in ${from === "prod" ? ".env.prod.local" : ".env.local"} / the service-account key: ${missing.join(", ")}`);
  process.exit(1);
}
const r2Missing = r2.filter(([, v]) => !v?.trim()).map(([n]) => n);
if (r2Missing.length) {
  console.warn(`! Cloudflare R2 is not configured (${r2Missing.join(", ")}). Skipping it: photo and document uploads won't work in production until it is.`);
}
// Vercel keeps a value that isn't sent. The testing site may still hold production's from before the
// split, so one left out here would leave it on production's bucket, Worker or cache secret.
if (from === "uat" && target !== "development") {
  const left = [...r2Missing, ...["EASYSTAY_WORKER_URL", "CACHE_SYNC_SECRET"].filter((n) => !env[n]?.trim())];
  if (left.length) {
    console.error(`The testing site needs its own value for: ${left.join(", ")}.\nFill them in .env.local (EASYSTAY_WORKER_URL=off while testing has no Worker).`);
    process.exit(1);
  }
}
const vars: Var[] = [...required, ...(r2Missing.length ? [] : r2), ...optional.filter(([, v]) => v?.trim())];
if (!vars.some(([n]) => n === "CACHE_SYNC_SECRET")) {
  console.warn("! CACHE_SYNC_SECRET not set: the cacheSync Cloud Function can't tell this deployment about changes made in the app.");
}
if (!vars.some(([n]) => n === "NEXT_PUBLIC_SITE_URL")) {
  console.warn("! NEXT_PUBLIC_SITE_URL not set: canonical links and the sitemap will use the Vercel production URL. Pass --site-url=https://… to set it.");
}

for (const k of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST"]) {
  if (env[k]) console.warn(`! ${k} is set locally; it is NOT sent to Vercel.`);
}

console.log(`${dryRun ? "Would set" : "Setting"} ${vars.length} variables on Vercel (${target}) for ${env.FIREBASE_PROJECT_ID}:`);
let failed = 0;
for (const [name, value, secret] of vars) {
  if (dryRun) {
    console.log(`  · ${name}${secret ? " (sensitive)" : ""}`);
    continue;
  }
  const r = spawnSync(
    "npx",
    ["-y", "vercel@latest", "env", "add", name, target, "--force", ...(secret ? ["--sensitive"] : [])],
    { input: value, encoding: "utf8" },
  );
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${ok ? "" : ` — ${(r.stderr || r.stdout).trim().split("\n").pop()}`}`);
}
if (!dryRun) console.log(failed ? `\n${failed} failed.` : "\nDone. Redeploy for the new values to take effect.");
process.exit(failed ? 1 : 0);
