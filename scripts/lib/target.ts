/**
 * Which Firebase project a script is about to change, and whether it may. The scripts read
 * .env.local, which points at the live project: a slip of the hand must not rewrite live content
 * or hand out admin access. Anything that isn't an emulator needs `--live`.
 */

export interface LiveGuard {
  /** What the script is pointed at, for printing before anything else happens. */
  target: string;
  /** Why the script must stop, or null when it may go on. */
  refusal: string | null;
}

export function liveGuard(opts: {
  env: Record<string, string | undefined>;
  /** The emulator this script would talk to: FIRESTORE_EMULATOR_HOST or FIREBASE_AUTH_EMULATOR_HOST. */
  emulatorVar: "FIRESTORE_EMULATOR_HOST" | "FIREBASE_AUTH_EMULATOR_HOST";
  args: string[];
  /** What would happen, for the message ("replace content documents"). */
  action: string;
}): LiveGuard {
  const emulator = opts.env[opts.emulatorVar]?.trim();
  if (emulator) return { target: `emulator ${emulator}`, refusal: null };
  const projectId = opts.env.FIREBASE_PROJECT_ID?.trim() || opts.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || "(no project id set)";
  const target = `LIVE project ${projectId}`;
  if (opts.args.includes("--live")) return { target, refusal: null };
  return {
    target,
    refusal: `Refusing to ${opts.action} in the ${target}. Add --live if that is what you mean, or set ${opts.emulatorVar} to use an emulator.`,
  };
}
