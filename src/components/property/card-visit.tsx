"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { BookVisitDialog, VisitStatusDialog } from "@/components/property/visit-booking";
import { type Visit, visitIsOpen } from "@/lib/manage/community";
import { watchMyVisit } from "@/lib/visits/client";
import type { PropertyDetail } from "@/types/api";

/**
 * Booking a visit from a listing's card: the form, or where the visit stands when this person
 * already has one open here. A card knows neither, so it is looked up first; `onReady` tells the
 * card when a sheet is up. Loaded on demand: it brings the Firestore SDK.
 */
export function CardVisit({ p, uid, onReady, onClose }: { p: PropertyDetail; uid: string; onReady: () => void; onClose: () => void }) {
  const [visit, setVisit] = useState<Visit | null>(null);
  // Settled by the first answer: a visit requested in the form mustn't swap the form for its status.
  const [sheet, setSheet] = useState<"book" | "status" | null>(null);

  const answer = useEffectEvent((v: Visit | null) => {
    const open = !!v && visitIsOpen(v);
    setVisit(v);
    if (!sheet) {
      setSheet(open ? "status" : "book");
      onReady();
    } else if (sheet === "status" && !open) onClose(); // cancelled, or they said they went
  });
  // No access reads as "no visit", as on the listing's page.
  useEffect(() => watchMyVisit(p.id, uid, (v) => answer(v), () => answer(null)), [p.id, uid]);

  if (sheet === "book") return <BookVisitDialog p={p} onClose={onClose} />;
  if (sheet === "status" && visit) return <VisitStatusDialog v={visit} p={p} onClose={onClose} />;
  return null;
}
