"use client";

/**
 * Everything Firebase in one place, for the screens that use Firestore (Manage, My Stay, visits,
 * the admin console). Same names and behaviour as before the split.
 *
 * The public site imports `./firebase-auth` instead: importing this file brings the Firestore
 * SDK along (it is not tree-shaken away), which a visitor reading a listing never needs.
 */
export { APPLE_SIGN_IN_ENABLED, firebaseAuth, firebaseConfigured } from "./firebase-auth";
export { firestoreDb } from "./firestore";
