/**
 * Deploys firestore.rules and firestore.indexes.json to the project in
 * .env.local. Authenticates with the service account (GOOGLE_APPLICATION_CREDENTIALS)
 * or, failing that, your `firebase login` session.
 *   npm run deploy:firestore               # rules + indexes
 *   npm run deploy:firestore -- --rules    # rules only
 *   npm run deploy:firestore -- --env=prod # the production project (.env.prod.local)
 */
import { spawnSync } from "node:child_process";
import { loadEnv } from "./lib/env";

loadEnv();

const project = process.env.FIREBASE_PROJECT_ID;
if (!project) {
  console.error("Set FIREBASE_PROJECT_ID in .env.local first.");
  process.exit(1);
}
console.log(`Deploying to ${project}`);
const r = spawnSync(
  "npx",
  [
    "-y",
    "firebase-tools@latest",
    "deploy",
    "--only",
    process.argv.includes("--rules") ? "firestore:rules" : "firestore:rules,firestore:indexes",
    "--project",
    project,
    "--non-interactive",
  ],
  { stdio: "inherit", env: process.env },
);
process.exit(r.status ?? 1);
