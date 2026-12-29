"use client";

/**
 * A seeker's visit to one listing, as the app keeps it: visits/{propertyId}_{seekerUid}. The browser
 * writes it straight to Firestore (the shared rules check every field, the listing's slots and the
 * 15-day window), then tells the Worker so the owner is notified. The owner answers in the app or in
 * Manage → Visits: accepts, suggests another of their slots, or declines.
 */
import { doc, onSnapshot, setDoc, updateDoc } from "firebase/firestore";
import { firebaseAuth, firestoreDb } from "@/lib/client/firebase";
import { type Visit, visitFromFirestore } from "@/lib/manage/community";
import { PENDING_MESSAGE } from "@/lib/manage/models";

export const visitId = (propertyId: string, uid: string) => `${propertyId}_${uid}`;

/** What the seeker can do next with their visit. */
export type SeekerMove = "cancel" | "accept" | "visited";
const MOVE_STATUS: Record<SeekerMove, Visit["status"]> = { cancel: "CANCELLED", accept: "ACCEPTED", visited: "DONE" };

export interface VisitRequest {
  propertyId: string;
  ownerId: string;
  propertyName: string;
  /** Midnight of the visit day, on this device's clock (as the app and Manage read it). */
  date: number;
  slot: string;
  seekerName: string;
  seekerPhone: string;
  note: string;
}

export class VisitError extends Error {
  /**
   * "pending": the request got no answer in time, but Firestore keeps it in this tab and sends it
   * when the connection is back. Something to tell the person, not a failure to book again.
   */
  constructor(
    message: string,
    public readonly kind: "failed" | "pending" = "failed",
  ) {
    super(message);
    this.name = "VisitError";
  }
}

const NETWORK_CODES = new Set(["unavailable", "network-request-failed", "deadline-exceeded"]);

/**
 * Firestore's refusal or a dropped connection, in words; never spins for ever. No answer in 20
 * seconds is "pending" (see VisitError.kind): the write is still queued, not lost.
 */
export async function write(work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new VisitError(PENDING_MESSAGE, "pending")), 20_000);
      }),
    ]);
  } catch (e) {
    if (e instanceof VisitError) throw e;
    const code = (e as { code?: string }).code?.replace(/^firestore\//, "");
    if (code && NETWORK_CODES.has(code)) throw new VisitError("No connection. Check your internet and try again.");
    if (code === "permission-denied") {
      throw new VisitError("This time can’t be booked any more. The listing may have changed or stopped taking visits. Reload and try again.");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Tells the Worker (through this site) so the other side hears about it. Already saved, so a failure is only logged. */
async function notify(id: string) {
  try {
    const token = await firebaseAuth().currentUser?.getIdToken();
    if (!token) return;
    await fetch("/api/worker/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: "visit", id }),
      keepalive: true,
    });
  } catch (e) {
    console.warn("[visits] couldn't tell the Worker:", e instanceof Error ? e.message : e);
  }
}

const me = () => {
  const uid = firebaseAuth().currentUser?.uid;
  if (!uid) throw new VisitError("Log in to book a visit.");
  return uid;
};

/** The signed-in seeker's visit to this listing, live; null when they never asked. */
export function watchMyVisit(propertyId: string, uid: string, onData: (v: Visit | null) => void, onError: (e: Error) => void): () => void {
  return onSnapshot(
    doc(firestoreDb(), "visits", visitId(propertyId, uid)),
    (s) => onData(s.exists() ? visitFromFirestore(s.id, s.data()) : null),
    onError,
  );
}

/** A new request, or a new one after the last visit ended (done or cancelled): the rules allow both. */
export async function requestVisit(r: VisitRequest): Promise<void> {
  const uid = me();
  const id = visitId(r.propertyId, uid);
  const now = Date.now();
  await write(
    setDoc(doc(firestoreDb(), "visits", id), {
      propertyId: r.propertyId,
      ownerId: r.ownerId,
      seekerUid: uid,
      seekerName: r.seekerName.trim().slice(0, 60),
      seekerPhone: r.seekerPhone.trim().slice(0, 20),
      propertyName: r.propertyName.trim().slice(0, 80),
      date: r.date,
      slot: r.slot,
      note: r.note.trim().slice(0, 300),
      status: "REQUESTED",
      createdAt: now,
      updatedAt: now,
      lastBy: "SEEKER",
    }).then(() => void notify(id)), // the owner is told once it has reached the server, also when that takes a while
  );
}

/** Cancel, take the owner's suggested time, or say they visited. */
export async function moveVisit(propertyId: string, move: SeekerMove): Promise<void> {
  const id = visitId(propertyId, me());
  await write(updateDoc(doc(firestoreDb(), "visits", id), { status: MOVE_STATUS[move], updatedAt: Date.now(), lastBy: "SEEKER" }).then(() => void notify(id)));
}
