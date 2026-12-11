"use client";

import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** Show "Continue with Apple" only once the Apple provider is on in Firebase Auth. */
export const APPLE_SIGN_IN_ENABLED = process.env.NEXT_PUBLIC_APPLE_SIGN_IN === "1";

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

export function firebaseConfigured(): boolean {
  return !!(config.apiKey && config.projectId);
}

/** Firebase Auth for the browser. Most data goes through /api; property management uses `firestoreDb`. */
export function firebaseAuth(): Auth {
  if (auth) return auth;
  if (!firebaseConfigured()) {
    throw new Error("Firebase is not configured. Copy .env.example to .env.local and fill in your project keys.");
  }
  app = getApps()[0] ?? initializeApp(config);
  auth = getAuth(app);
  auth.useDeviceLanguage();
  const emulator = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator) connectAuthEmulator(auth, `http://${emulator}`, { disableWarnings: true });
  return auth;
}

/**
 * Firestore for the browser, under the shared security rules. Used by property management
 * (src/lib/manage), which writes exactly what the app writes; everything else goes through /api.
 */
export function firestoreDb(): Firestore {
  if (db) return db;
  firebaseAuth(); // makes sure the app exists and the user's sign-in is attached
  db = getFirestore(app!);
  const emulator = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST;
  if (emulator) {
    const [host, port] = emulator.split(":");
    connectFirestoreEmulator(db, host, Number(port));
  }
  return db;
}
