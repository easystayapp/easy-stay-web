"use client";

/**
 * Firebase app + Auth for the browser, and nothing else. The public site's pages import this
 * file (not `./firebase`) so the Firestore SDK stays out of what every visitor downloads:
 * Firestore lives in `./firestore` and is loaded only by the screens that use it.
 */
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** Where sign-in is served from: see `./redirect-sign-in`. */
export const AUTH_DOMAIN = config.authDomain;

/** Show "Continue with Apple" only once the Apple provider is on in Firebase Auth. */
export const APPLE_SIGN_IN_ENABLED = process.env.NEXT_PUBLIC_APPLE_SIGN_IN === "1";

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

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

/** The Firebase app, with the user's sign-in attached (for `./firestore`). */
export function firebaseApp(): FirebaseApp {
  firebaseAuth();
  return app!;
}
