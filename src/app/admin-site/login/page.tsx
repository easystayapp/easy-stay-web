"use client";

import Image from "next/image";
import { browserSessionPersistence, setPersistence, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminApiError, adminFetch } from "@/lib/client/admin-api";
import { firebaseAuth } from "@/lib/client/firebase";
import { Field, field } from "@/components/admin/ui";

/** Email + password only, on its own origin. Non-admin accounts are signed straight back out. */
export default function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const auth = firebaseAuth();
      await setPersistence(auth, browserSessionPersistence); // closing the tab signs out
      await signInWithEmailAndPassword(auth, email.trim(), password);
      await adminFetch("/me"); // throws unless this account is an admin
    } catch (err) {
      await signOut(firebaseAuth()).catch(() => {});
      const code = (err as { code?: string }).code;
      const status = err instanceof AdminApiError ? err.status : null;
      setError(
        code === "auth/network-request-failed"
          ? "Couldn’t reach EasyStay. Check your connection and try again."
          : code === "auth/too-many-requests"
            ? "Too many attempts. Wait a few minutes, then try again."
            : code?.startsWith("auth/")
              ? "Incorrect email or password."
              : status === 403 && err instanceof AdminApiError && /verify your email/i.test(err.message)
                ? "Verify this account’s email address first, then sign in again."
                : status === 401 || status === 403
                  ? "This account doesn’t have admin access. Ask an EasyStay admin to add it."
                  : "Couldn’t check your access just now. Try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="admin-float w-full max-w-sm rounded-2xl p-7">
        <Image src="/brand/logo-mark.png" alt="" width={44} height={39} className="mb-5 h-auto w-11" priority />
        <h1 className="text-2xl font-bold tracking-tight">EasyStay <span className="text-brand">Admin</span></h1>
        <p className="mt-1 mb-6 text-sm text-muted-2">For the EasyStay team. Closing the tab signs you out.</p>
        <div className="grid gap-3">
          <Field label="Email">
            <input className={field} type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={field} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
        </div>
        {error && <p role="alert" className="mt-3 text-sm font-semibold text-brand-dark">{error}</p>}
        <Button type="submit" className="mt-5 w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
    </main>
  );
}
