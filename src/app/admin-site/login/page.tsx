"use client";

import { browserSessionPersistence, setPersistence, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { adminFetch } from "@/lib/client/admin-api";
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
      setError(
        code?.startsWith("auth/") ? "Incorrect email or password." : "This account doesn’t have admin access. Ask an EasyStay admin to add it.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="glass-strong w-full max-w-sm rounded-[1.75rem] p-7">
        <span className="mb-5 flex size-11 items-center justify-center rounded-2xl bg-coral text-lg font-extrabold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_10px_24px_-8px_rgb(255_77_99/0.7)]" aria-hidden>E</span>
        <h1 className="text-2xl font-extrabold tracking-tight">EasyStay <span className="text-brand">Admin</span></h1>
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
