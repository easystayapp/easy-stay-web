/**
 * Writes a service-account key into the environment's settings file as environment variables
 * (never prints them):
 *   FIREBASE_SERVICE_ACCOUNT  whole JSON, base64, one line: the easiest to paste into a host
 *   FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY  the same credentials as two variables
 *
 *   npm run env:service-account                      # testing: ./service-account.uat.json into .env.local
 *   npm run env:service-account -- path/to/key.json  # after rotating the key
 *   npm run env:service-account -- --env=prod        # production: ./service-account.json into .env.prod.local
 */
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { PROD_FILE, PROD_PROJECT, envName, withoutEnv } from "./lib/env";

const args = process.argv.slice(2);
const prod = envName(args) === "prod";
const file = withoutEnv(args)[0] ?? (prod ? "service-account.json" : "service-account.uat.json");
if (!existsSync(file)) {
  console.error(`No ${file}. Download it from Firebase → Project settings → Service accounts.`);
  process.exit(1);
}
const sa = JSON.parse(readFileSync(file, "utf8")) as { project_id?: string; client_email?: string; private_key?: string; private_key_id?: string };
if (!sa.client_email || !sa.private_key || !sa.project_id) {
  console.error(`${file} is not a service-account key (missing client_email / private_key / project_id).`);
  process.exit(1);
}
// A key in the other environment's file would point it at the wrong database.
if (prod !== (sa.project_id === PROD_PROJECT)) {
  console.error(`${file} is the key of ${sa.project_id}, which is ${prod ? `not production (${PROD_PROJECT})` : "production. For production add --env=prod"}.`);
  process.exit(1);
}
if (prod && !existsSync(PROD_FILE)) {
  console.error(`No ${PROD_FILE}. Make it first: cp .env.local .env.prod.local`);
  process.exit(1);
}
const values: Record<string, string> = {
  FIREBASE_SERVICE_ACCOUNT: Buffer.from(JSON.stringify(sa)).toString("base64"),
  FIREBASE_CLIENT_EMAIL: sa.client_email,
  FIREBASE_PRIVATE_KEY: `"${sa.private_key.replace(/\n/g, "\\n")}"`,
  // The Firebase CLI signs in with the file (deploy:firestore); the website uses the values above.
  GOOGLE_APPLICATION_CREDENTIALS: file,
};

for (const target of [prod ? PROD_FILE : ".env.local"]) {
  if (!existsSync(target)) continue;
  let text = readFileSync(target, "utf8");
  for (const [k, v] of Object.entries(values)) {
    const line = new RegExp(`^#?\\s*${k}=.*$`, "m");
    text = line.test(text) ? text.replace(line, () => `${k}=${v}`) : `${text.trimEnd()}\n${k}=${v}\n`;
  }
  writeFileSync(target, text);
  chmodSync(target, 0o600);
  console.log(`✓ ${target}: ${Object.keys(values).join(", ")}`);
}
console.log(`Key id ${sa.private_key_id?.slice(0, 8)}… for ${sa.project_id}. Copy FIREBASE_SERVICE_ACCOUNT to your host, then redeploy.`);
