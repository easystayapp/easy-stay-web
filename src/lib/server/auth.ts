/**
 * Identity is kept separate from data storage: the API trusts a bearer
 * token, verified here, and services only see `AuthUser`. Swapping the
 * database never touches auth, and swapping the auth provider only touches
 * this file.
 */
import { DomainError } from "@/lib/domain/errors";
import { canLookUpUsers, getAdminApp } from "./firebase-admin";

export interface AuthUser {
  uid: string;
  email: string | null;
  name: string | null;
  picture: string | null;
  emailVerified: boolean;
  /** `admin` custom claim (set with the Admin SDK). */
  admin: boolean;
  /** When the user last actually signed in (ms). */
  authTime: number;
  /**
   * The verified Firebase ID token, forwarded as the caller's identity to the
   * EasyStay Worker (events). Never stored or logged.
   */
  idToken: string;
}

export interface VerifyOptions {
  /**
   * Also ask Firebase Auth whether the session was revoked or the account disabled or deleted
   * since the token was issued (one more call to Auth). An ID token is otherwise good for up to
   * an hour whatever happened to the account, so writes ask; reads don't, to stay fast.
   */
  checkRevoked?: boolean;
}

export async function verifyBearer(header: string | null, opts: VerifyOptions = {}): Promise<AuthUser | null> {
  const token = header?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  // Loaded only when a request carries a token, so public routes never depend on the Auth module.
  const { getAuth } = await import("firebase-admin/auth");
  try {
    // Asking needs credentials: without them (local, in-memory backend) the token alone is checked.
    const t = await getAuth(getAdminApp()).verifyIdToken(token, !!opts.checkRevoked && canLookUpUsers());
    return {
      uid: t.uid,
      email: t.email ?? null,
      name: (t.name as string | undefined) ?? null,
      picture: t.picture ?? null,
      emailVerified: t.email_verified === true,
      admin: t.admin === true,
      authTime: (t.auth_time ?? 0) * 1000,
      idToken: token,
    };
  } catch {
    throw new DomainError("unauthenticated", "Your session has expired. Please log in again.");
  }
}

/**
 * Whether the account still exists. An ID token outlives a deleted account by up to an hour, so this
 * is asked before a profile is made. True when it can't be asked: a new person must be able to start.
 */
export async function hasSignIn(uid: string): Promise<boolean> {
  if (!canLookUpUsers()) return true;
  const { getAuth } = await import("firebase-admin/auth");
  return getAuth(getAdminApp()).getUser(uid).then(
    () => true,
    (e: { code?: string }) => {
      if (e?.code === "auth/user-not-found") return false;
      console.warn(`[auth] couldn't check the sign-in of ${uid}`, e);
      return true;
    },
  );
}
