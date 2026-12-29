"use client";

import {
  GoogleAuthProvider,
  OAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signOut as fbSignOut,
  type User as FirebaseUser,
} from "firebase/auth";
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoginDialog, type LoginCopy } from "@/components/auth/login-dialog";
import { api } from "@/lib/client/api";
import { firebaseAuth, firebaseConfigured } from "@/lib/client/firebase-auth";
import type { Me } from "@/types/api";

export interface AuthContextValue {
  /** Firebase has reported the initial auth state. */
  ready: boolean;
  configured: boolean;
  user: FirebaseUser | null;
  /** Profile from our API; null while signed out or loading. */
  me: Me | null;
  /** Signed in, but the profile could not be loaded (network or server error): offer a retry with `refreshMe`. */
  meError: boolean;
  refreshMe: () => Promise<Me | null>;
  signInWithGoogle: () => Promise<void>;
  /** Sign in with Apple, as in the app. Apple shares the name only on the first sign-in. */
  signInWithApple: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Opens the login dialog if needed; resolves true once signed in. */
  requireLogin: (copy?: LoginCopy) => Promise<boolean>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configured = firebaseConfigured();
  const [ready, setReady] = useState(!configured);
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState(false);
  const [dialog, setDialog] = useState<{ copy?: LoginCopy } | null>(null);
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

  useEffect(() => {
    if (!configured) return;
    let lastUid: string | null | undefined;
    return onIdTokenChanged(firebaseAuth(), async (u) => {
      setUser(u);
      if (u?.uid !== lastUid) {
        lastUid = u?.uid ?? null;
        if (u) await refreshMe();
        else {
          setMe(null);
          setMeError(false);
        }
      }
      setReady(true);
    });
  }, [configured, refreshMe]);

  const signInWithGoogle = useCallback(async () => {
    await signInWithPopup(firebaseAuth(), new GoogleAuthProvider());
    await refreshMe();
  }, [refreshMe]);

  const signInWithApple = useCallback(async () => {
    const provider = new OAuthProvider("apple.com");
    provider.addScope("email");
    provider.addScope("name");
    await signInWithPopup(firebaseAuth(), provider);
    await refreshMe();
  }, [refreshMe]);

  const signOut = useCallback(async () => {
    if (configured) await fbSignOut(firebaseAuth());
    setMe(null);
    setMeError(false);
  }, [configured]);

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
    () => ({ ready, configured, user, me, meError, refreshMe, signInWithGoogle, signInWithApple, signOut, requireLogin }),
    [ready, configured, user, me, meError, refreshMe, signInWithGoogle, signInWithApple, signOut, requireLogin],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {dialog && (
        <LoginDialog copy={dialog.copy} onClose={() => closeDialog(false)} onDone={() => closeDialog(true)} />
      )}
    </AuthContext.Provider>
  );
}
