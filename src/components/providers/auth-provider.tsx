"use client";

import {
  GoogleAuthProvider,
  OAuthProvider,
  getRedirectResult,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
  type AuthProvider as SignInProvider,
  type User as FirebaseUser,
} from "firebase/auth";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoginDialog, type LoginCopy } from "@/components/auth/login-dialog";
import { useToast } from "@/hooks/use-toast";
import { api, errorMessage } from "@/lib/client/api";
import { AUTH_DOMAIN, firebaseAuth, firebaseConfigured } from "@/lib/client/firebase-auth";
import { markWelcomeSeen } from "@/lib/client/prefs";
import { cameBack, rememberReturn, signsInHere, takeReturn } from "@/lib/client/redirect-sign-in";
import type { Me } from "@/types/api";

export interface AuthContextValue {
  /** Firebase has reported the initial auth state, and nobody is on their way out (see `signOut`). */
  ready: boolean;
  configured: boolean;
  user: FirebaseUser | null;
  /** Profile from our API; null while signed out or loading. */
  me: Me | null;
  /** Signed in, but the profile could not be loaded (network or server error): offer a retry with `refreshMe`. */
  meError: boolean;
  refreshMe: () => Promise<Me | null>;
  /**
   * Resolves with the profile of the person who signed in (null when it could not be loaded). On an
   * iPhone the tab itself may go to Google instead: then the page loads afresh, and opens `after`.
   */
  signInWithGoogle: (after?: string) => Promise<Me | null>;
  /** Sign in with Apple, as in the app. Apple shares the name only on the first sign-in. */
  signInWithApple: () => Promise<Me | null>;
  /** Signs out and opens the home page, wherever it was asked for. */
  signOut: () => Promise<void>;
  /** Opens the login dialog if needed; resolves true once signed in. */
  requireLogin: (copy?: LoginCopy) => Promise<boolean>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = firebaseConfigured();
  const router = useRouter();
  const pathname = usePathname();
  // The page being left after signing out. Until the home page is up it reads as still loading, so a
  // page that needs an account doesn't ask the person who just left to log in again.
  const [leaving, setLeaving] = useState<string | null>(null);
  if (leaving !== null && leaving !== pathname) setLeaving(null);
  const [ready, setReady] = useState(!configured);
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState(false);
  const [dialog, setDialog] = useState<{ copy?: LoginCopy; step?: "name" } | null>(null);
  const toast = useToast();
  const pending = useRef<((ok: boolean) => void) | null>(null);

  const refreshMe = useCallback(async () => {
    if (!configured || !firebaseAuth().currentUser) {
      setMe(null);
      setMeError(false);
      return null;
    }
    try {
      const m = await api.me();
      setMe(m);
      setMeError(false);
      return m;
    } catch {
      setMe(null);
      // Not the same as "signed out": screens waiting for the profile show a retry instead of loading for ever.
      setMeError(true);
      return null;
    }
  }, [configured]);

  // Signing in is noticed twice: by the listener below and by the button that started it. Both wait for one load.
  const signedIn = useRef<{ uid: string; me: Promise<Me | null> } | null>(null);
  const loadOnce = useCallback(
    (uid: string) => {
      if (signedIn.current?.uid !== uid) signedIn.current = { uid, me: refreshMe() };
      return signedIn.current.me;
    },
    [refreshMe],
  );

  useEffect(() => {
    if (!configured) return;
    let lastUid: string | null | undefined;
    return onIdTokenChanged(firebaseAuth(), async (u) => {
      setUser(u);
      if (u?.uid !== lastUid) {
        lastUid = u?.uid ?? null;
        if (u) await loadOnce(u.uid);
        else {
          signedIn.current = null;
          setMe(null);
          setMeError(false);
        }
      }
      setReady(true);
    });
  }, [configured, loadOnce]);

  // Back from signing in with the tab itself (lib/client/redirect-sign-in). The listener above signs the
  // person in; what the sign-in window would have been followed by is picked up here.
  useEffect(() => {
    const back = configured ? takeReturn() : null;
    if (!back) return;
    void (async () => {
      try {
        const result = await getRedirectResult(firebaseAuth());
        if (!result) return toast("Sign-in didn't finish. Please try again.", "error");
        const m = (await loadOnce(result.user.uid)) ?? (await refreshMe());
        if (back.after) router.replace(back.after);
        else if (back.dialog && m && !m.displayName) setDialog({ step: "name" });
      } catch (e) {
        toast(errorMessage(e), "error");
      }
    })();
  }, [configured, loadOnce, refreshMe, router, toast]);

  const signInWith = useCallback(
    async (provider: SignInProvider, after?: string) => {
      const auth = firebaseAuth();
      if (signsInHere(navigator, window.location.host, AUTH_DOMAIN)) {
        rememberReturn({ after, dialog: pending.current !== null });
        try {
          return await Promise.race([signInWithRedirect(auth, provider), cameBack()]);
        } catch (e) {
          takeReturn(); // it never left, or came back without an answer
          throw e;
        }
      }
      const { user: u } = await signInWithPopup(auth, provider);
      return (await loadOnce(u.uid)) ?? refreshMe();
    },
    [loadOnce, refreshMe],
  );

  const signInWithGoogle = useCallback((after?: string) => signInWith(new GoogleAuthProvider(), after), [signInWith]);

  const signInWithApple = useCallback(() => {
    const provider = new OAuthProvider("apple.com");
    provider.addScope("email");
    provider.addScope("name");
    return signInWith(provider);
  }, [signInWith]);

  const signOut = useCallback(async () => {
    if (pathname !== "/") setLeaving(pathname);
    try {
      if (configured) await fbSignOut(firebaseAuth());
    } catch (e) {
      setLeaving(null); // still signed in: stay on the page
      throw e;
    }
    setMe(null);
    setMeError(false);
    // On a phone the home page opens the welcome pages first for a newcomer, which this person isn't.
    markWelcomeSeen();
    // Replaced, not added: Back shouldn't return to a page that now needs a login.
    router.replace("/");
  }, [configured, pathname, router]);

  const requireLogin = useCallback(
    (copy?: LoginCopy) => {
      if (configured && firebaseAuth().currentUser) return Promise.resolve(true);
      pending.current?.(false);
      setDialog({ copy });
      return new Promise<boolean>((resolve) => {
        pending.current = resolve;
      });
    },
    [configured],
  );

  const closeDialog = (ok: boolean) => {
    setDialog(null);
    pending.current?.(ok);
    pending.current = null;
  };

  const value = useMemo<AuthContextValue>(
    () => ({ ready: ready && leaving === null, configured, user, me, meError, refreshMe, signInWithGoogle, signInWithApple, signOut, requireLogin }),
    [ready, leaving, configured, user, me, meError, refreshMe, signInWithGoogle, signInWithApple, signOut, requireLogin],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {dialog && (
        <LoginDialog copy={dialog.copy} firstStep={dialog.step} onClose={() => closeDialog(false)} onDone={() => closeDialog(true)} />
      )}
    </AuthContext.Provider>
  );
}
