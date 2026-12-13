/**
 * Password rule for admin console accounts (scripts/make-admin.ts): at least 8 characters,
 * with a letter, a number and a symbol. Returns what's missing, or null when the password is fine.
 */
export function adminPasswordProblem(password: string): string | null {
  const missing = [
    password.length < 8 && "at least 8 characters",
    !/[a-z]/i.test(password) && "a letter",
    !/\d/.test(password) && "a number",
    !/[^a-z0-9]/i.test(password) && "a symbol",
  ].filter(Boolean);
  return missing.length ? `The password needs ${missing.join(", ")}.` : null;
}
