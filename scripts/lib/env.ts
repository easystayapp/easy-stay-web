/**
 * Which environment a script works on. There are two Firebase projects:
 *   prod  .env.prod.local   easy-stay-b8014, real users: only with `--env=prod`
 *   uat   .env.local        a project of its own, for development and testing (the default)
 *
 * The file is not called .env.production.local on purpose: Next loads that one by itself in every
 * local `next build`, which would point a build on a laptop at the real database.
 */
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { isUatHost } from "../../src/lib/domain/hosts";

/** The project real users are in. Testing settings that name it are a mistake. */
export const PROD_PROJECT = "easy-stay-b8014";
export const PROD_FILE = ".env.prod.local";

export type EnvName = "uat" | "prod";
type Vars = Record<string, string | undefined>;

/** `--env=prod` or `--env=uat`; uat when not given. */
export function envName(args: string[]): EnvName {
  const given = args.filter((a) => a === "--env" || a.startsWith("--env="));
  if (!given.length) return "uat";
  const v = given[0].slice("--env=".length);
  if (given.length > 1 || (v !== "prod" && v !== "uat")) throw new Error("Use --env=prod or --env=uat.");
  return v;
}

/** The arguments without `--env=…`, for scripts that read the rest by position. */
export const withoutEnv = (args: string[]) => args.filter((a) => !a.startsWith("--env"));

/** The projects the service-account keys in a file belong to. A file can hold the key in three ways: all must agree. */
function keyProjects(env: Vars): string[] {
  const read = (get: () => string | undefined | null) => {
    try {
      return get() ?? null;
    } catch {
      return null;
    }
  };
  const raw = env.FIREBASE_SERVICE_ACCOUNT?.trim();
  const file = env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  return [
    read(() => raw && JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")).project_id),
    read(() => /@([a-z0-9-]+)\.iam\.gserviceaccount\.com$/.exec(env.FIREBASE_CLIENT_EMAIL?.trim() ?? "")?.[1]),
    read(() => file && JSON.parse(readFileSync(file, "utf8")).project_id),
  ].filter((p): p is string => !!p);
}

/** What is wrong with a production file, or null. */
export function prodProblem(env: Vars): string | null {
  const project = env.FIREBASE_PROJECT_ID?.trim();
  if (project !== PROD_PROJECT) return `FIREBASE_PROJECT_ID is ${project || "not filled in"}; production is ${PROD_PROJECT}`;
  const site = env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (site && site !== project) return `NEXT_PUBLIC_FIREBASE_PROJECT_ID (${site}) is not FIREBASE_PROJECT_ID (${project})`;
  const url = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (url && isUatHost(url.replace(/^https?:\/\//, ""))) return `NEXT_PUBLIC_SITE_URL is ${url}, the testing site`;
  const key = keyProjects(env).find((p) => p !== project);
  return key ? `a service-account key belongs to ${key}, not ${project}` : null;
}

const bucket = (env: Vars) => (env.R2_BUCKET || env.R2_BUCKET_NAME)?.trim();

/** What of production is in the testing settings, or null. `prod` is the production file, when there is one. */
export function uatProblem(env: Vars, prod: Vars = {}): string | null {
  for (const k of ["FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_PROJECT_ID"]) if (env[k]?.trim() === PROD_PROJECT) return `${k} is ${PROD_PROJECT}, the production project`;
  if (keyProjects(env).includes(PROD_PROJECT)) return "a service-account key belongs to the production project";
  if (bucket(env) && bucket(env) === bucket(prod)) return `R2_BUCKET is ${bucket(env)}, production's bucket`;
  if (/^https?:\/\/easystay-worker\./.test(env.EASYSTAY_WORKER_URL?.trim() ?? "")) return "EASYSTAY_WORKER_URL is production's Worker";
  return null;
}

/** Set by a shell or for the emulators; production must take them from its own file or not at all. */
const OURS = /^(FIREBASE_|FIRESTORE_|NEXT_PUBLIC_|R2_|GOOGLE_APPLICATION_CREDENTIALS$|GCLOUD_PROJECT$|DATA_BACKEND$|STORAGE_BACKEND$|EASYSTAY_WORKER_URL$|CACHE_SYNC_SECRET$|REQUIRE_EMAIL_VERIFICATION$)/;

/**
 * Loads the environment's file into process.env and says which it was. For uat the shell wins, and
 * production's settings are refused (unless an emulator is named). For prod only the file counts,
 * so nothing of UAT left in a terminal can mix with it.
 */
export function loadEnv(args: string[] = process.argv.slice(2), opts: { prod?: boolean } = {}): EnvName {
  try {
    const name = envName(args);
    if (name === "uat") {
      try {
        process.loadEnvFile(".env.local");
      } catch {
        /* rely on the shell environment */
      }
      const emulator = process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST;
      const problem = emulator ? null : uatProblem(process.env, existsSync(PROD_FILE) ? parseEnv(readFileSync(PROD_FILE, "utf8")) : {});
      if (problem) throw new Error(`Testing settings (.env.local): ${problem}. To work on production on purpose, add --env=prod. See docs/ENVIRONMENTS.md.`);
      return name;
    }
    if (opts.prod === false) throw new Error("This script writes demo data: it never runs on production.");
    if (!existsSync(PROD_FILE)) throw new Error(`No ${PROD_FILE}. Make it from today's settings: cp .env.local .env.prod.local (see docs/ENVIRONMENTS.md).`);
    const vars = parseEnv(readFileSync(PROD_FILE, "utf8"));
    const problem = prodProblem(vars);
    if (problem) throw new Error(`${PROD_FILE}: ${problem}.`);
    for (const k of Object.keys(process.env)) if (OURS.test(k)) delete process.env[k];
    Object.assign(process.env, vars);
    console.error(`PRODUCTION: ${vars.FIREBASE_PROJECT_ID}`);
    return name;
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
