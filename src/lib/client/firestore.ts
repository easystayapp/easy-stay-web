"use client";

import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import { firebaseApp } from "./firebase-auth";

let db: Firestore | null = null;

/**
 * Firestore for the browser, under the shared security rules. Used by property management
 * (src/lib/manage), which writes exactly what the app writes; everything else goes through /api.
 */
export function firestoreDb(): Firestore {
  if (db) return db;
  // Makes sure the app exists and the user's sign-in is attached.
  db = getFirestore(firebaseApp());
  const emulator = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST;
  if (emulator) {
    const [host, port] = emulator.split(":");
    connectFirestoreEmulator(db, host, Number(port));
  }
  return db;
}
