/**
 * Creates (or updates) an admin account: uat.admin.easystay.in, or admin.easystay.in with --env=prod.
 *   ADMIN_PASSWORD='pass@1234' npm run admin:create -- you@easystay.in --live   # 8+ characters: a letter, a number and a symbol
 *   npm run admin:create -- you@easystay.in 'pass@1234' --live                  # works too, but the password stays in your shell history
 *   npm run admin:create -- you@easystay.in --live                              # an existing account: admin access, password unchanged
 *   npm run admin:create -- you@easystay.in --revoke --live                     # remove admin access
 * Add --env=prod for the production project (.env.prod.local).
 * Sets the `admin` custom claim and marks the email verified (the console requires both).
 *
 * .env.local points at the live project, and this hands out (or takes away) access to everything
 * in it: against anything but the Auth emulator (FIREBASE_AUTH_EMULATOR_HOST) it needs `--live`.
 */
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "../src/lib/server/firebase-admin";
import { adminPasswordProblem } from "../src/lib/domain/password";
import { loadEnv, withoutEnv } from "./lib/env";
import { liveGuard } from "./lib/target";

const consoleHost = loadEnv() === "prod" ? "admin.easystay.in" : "uat.admin.easystay.in";

const FLAGS = ["--revoke", "--live"];
const args = withoutEnv(process.argv.slice(2));
// Only these are flags: a password may start with "--".
const [email, passwordArg] = args.filter((a) => !FLAGS.includes(a));
const revoke = args.includes("--revoke");
if (!email) {
  console.error("Usage: ADMIN_PASSWORD=<password> npm run admin:create -- <email> [--revoke] [--live]\n       (or: npm run admin:create -- <email> <password> [--live])");
  process.exit(1);
}

const guard = liveGuard({ env: process.env, emulatorVar: "FIREBASE_AUTH_EMULATOR_HOST", args, action: revoke ? "remove admin access" : "create or change an admin account" });
console.log(`Admin accounts → ${guard.target}`);
if (guard.refusal) {
  console.error(guard.refusal);
  process.exit(1);
}

if (passwordArg && !revoke) {
  console.warn("Note: a password given on the command line stays in your shell history. Next time: ADMIN_PASSWORD='…' npm run admin:create -- <email>");
}
// The command line wins when both are given; an empty variable is no password.
const password = revoke ? undefined : passwordArg || process.env.ADMIN_PASSWORD || undefined;

async function main() {
  const auth = getAuth(getAdminApp());
  const existing = await auth.getUserByEmail(email).catch(() => null);

  if (revoke) {
    if (!existing) throw new Error(`No user ${email}`);
    await auth.setCustomUserClaims(existing.uid, { ...existing.customClaims, admin: false });
    await auth.revokeRefreshTokens(existing.uid);
    console.log(`Removed admin access for ${email}.`);
  } else {
    if (!existing && !password) throw new Error("A new account needs a password: set ADMIN_PASSWORD.");
    const problem = password ? adminPasswordProblem(password) : null;
    if (problem) throw new Error(problem);
    const user = existing
      ? await auth.updateUser(existing.uid, { emailVerified: true, ...(password ? { password } : {}) })
      : await auth.createUser({ email, password, emailVerified: true });
    await auth.setCustomUserClaims(user.uid, { ...user.customClaims, admin: true });
    console.log(`${email} (${user.uid}) is now an admin. Sign in at https://${consoleHost}/login`);
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
