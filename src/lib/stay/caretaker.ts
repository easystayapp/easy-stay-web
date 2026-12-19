"use client";

/**
 * Whether the signed-in person looks after a place for its owner, for the public site's menus
 * (the Manage dashboard reads the buildings themselves, in `observeCaretaking`). Loaded with the
 * My Stay code, only once someone is signed in.
 */
import { FieldPath, collection, onSnapshot, query, where } from "firebase/firestore";
import { firestoreDb } from "@/lib/client/firebase";

/** The fields this needs from buildings/{id}: whose it is, and until when caretakers may work. */
export type CaredBuilding = { ownerId: unknown; teamUntil: unknown };

/**
 * Someone caretakes when an owner other than themselves added them (`members.<uid>`) and that owner's
 * trial or Pro plan still lets caretakers work (`teamUntil`, which the rules check too).
 */
export function caretakesAny(buildings: CaredBuilding[], uid: string, now: number): boolean {
  return buildings.some((b) => b.ownerId !== uid && typeof b.teamUntil === "number" && b.teamUntil > now);
}

/** Calls `onData` with true while `uid` caretakes at least one building; false on any error. */
export function observeCaretaker(uid: string, onData: (caretaker: boolean) => void): () => void {
  return onSnapshot(
    query(collection(firestoreDb(), "buildings"), where(new FieldPath("members", uid), "==", "caretaker")),
    (s) => onData(caretakesAny(s.docs.map((d) => d.data() as CaredBuilding), uid, Date.now())),
    () => onData(false),
  );
}
