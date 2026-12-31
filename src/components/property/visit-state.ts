"use client";

/**
 * The light half of visit booking: what the listing page needs before anyone opens the sheet.
 * Kept apart from ./visit-booking (the sheets, which write to Firestore) so that file, and the
 * Firestore SDK behind it, are downloaded only when they are used.
 */
import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { type Visit, visitIsOpen } from "@/lib/manage/community";
import type { PropertyDetail } from "@/types/api";

/** The signed-in seeker's visit to this listing, live. Null when signed out, for the owner, or never asked. */
export function useMyVisit(p: Pick<PropertyDetail, "id" | "viewerIsOwner"> | null): Visit | null {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const [visit, setVisit] = useState<{ key: string; v: Visit | null } | null>(null);
  const propertyId = p && !p.viewerIsOwner ? p.id : null;
  const key = propertyId && uid ? `${propertyId}_${uid}` : null;
  useEffect(() => {
    if (!key || !propertyId || !uid) return;
    let cancelled = false;
    let stop: (() => void) | null = null;
    // Firestore is fetched here, only for a signed-in person: a visitor reading the listing never downloads it.
    import("@/lib/visits/client")
      .then(({ watchMyVisit }) => {
        if (cancelled) return;
        stop = watchMyVisit(
          propertyId,
          uid,
          (v) => setVisit({ key, v }),
          // No access (e.g. signed out mid-way) reads as "no visit"; the button still works.
          () => setVisit({ key, v: null }),
        );
      })
      .catch(() => {
        if (!cancelled) setVisit({ key, v: null });
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [key, propertyId, uid]);
  return visit && visit.key === key ? visit.v : null;
}

/** Asked of a visitor before booking a visit. */
export const VISIT_LOGIN_COPY = { title: "Log in to book a visit", subtitle: "Pick a time that suits you. The owner confirms or suggests another." };

/** Whether this listing takes visit requests from the person looking at it. */
export const takesVisits = (p: PropertyDetail) => p.status === "active" && !p.viewerIsOwner;

/** The words on a visit button: what to do, or where their visit stands. */
export function visitButtonLabel(v: Visit | null): string {
  if (!v || !visitIsOpen(v)) return "Book a visit";
  return v.status === "REQUESTED" ? "Visit requested" : v.status === "ACCEPTED" ? "Visit confirmed" : "New time suggested";
}
