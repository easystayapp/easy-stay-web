"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import type { CaretakerRole, Caretaking } from "@/lib/stay/caretaker";
import type { StayRepo } from "@/lib/stay/repo";
import { type InboxNotice, type MyStay, stayEnded } from "@/lib/stay/stay";

interface StayValue {
  /** The signed-in person's stay; null when they aren't linked to one (or signed out). */
  stay: MyStay | null;
  /** The first answer hasn't come yet: don't show "not linked" in the meantime. */
  loading: boolean;
  /** Living there now (linked, and the owner hasn't recorded a move-out). */
  living: boolean;
  /** Looks after at least one place for its owner (and that owner's plan lets them work): Manage opens for them. */
  caretaker: boolean;
  /**
   * Their role as a caretaker: listed by another owner, "paused" when no such owner's plan lets them
   * work now. Any but "none" is a caretaker, who can't link a stay as a tenant. "none" until loaded.
   */
  caretaking: CaretakerRole;
  /** How many places (of other owners) list them as caretaker, paused ones included. */
  caredPlaces: number;
  /** Whether they are a caretaker is known (always, when signed out). */
  caretakingLoaded: boolean;
  /** Null until the repository has loaded (only for signed-in people). */
  repo: StayRepo | null;
  /** Notifications the EasyStay Worker kept for the person, newest first; null until loaded. */
  inbox: InboxNotice[] | null;
  markRead: (ids: string[]) => Promise<void>;
}

const NONE: StayValue = {
  stay: null,
  loading: false,
  living: false,
  caretaker: false,
  caretaking: "none",
  caredPlaces: 0,
  caretakingLoaded: true,
  repo: null,
  inbox: null,
  markRead: async () => {},
};
const StayCtx = createContext<StayValue>(NONE);

/** The stay and notifications of the signed-in person. Outside the provider: nothing, not loading. */
export const useStay = () => useContext(StayCtx);

/**
 * Keeps the signed-in person's stay and notification list current for the whole site: the bottom
 * bar and the header need to know whether they live somewhere, and the bell lists what the Worker
 * sent them. Firestore and the My Stay code load only once someone is signed in.
 */
export function StayProvider({ children }: { children: React.ReactNode }) {
  const { ready, user } = useAuth();
  const uid = user?.uid ?? null;
  const [repo, setRepo] = useState<StayRepo | null>(null);
  const [state, setState] = useState<{ uid: string | null; stay: MyStay | null; loaded: boolean; inbox: InboxNotice[] | null }>({ uid: null, stay: null, loaded: false, inbox: null });
  const [caring, setCaring] = useState<{ uid: string; caretaking: Caretaking } | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    let stops: (() => void)[] = [];
    void Promise.all([import("@/lib/stay/client"), import("@/lib/stay/caretaker")]).then(([{ makeStayRepo }, { observeCaretaker }]) => {
      if (cancelled) return;
      const r = makeStayRepo();
      setRepo(r);
      stops = [
        r.observeStay(uid, (stay) => setState((s) => ({ uid, stay, loaded: true, inbox: s.uid === uid ? s.inbox : null }))),
        r.observeInbox(uid, (inbox) => setState((s) => (s.uid === uid ? { ...s, inbox } : { uid, stay: null, loaded: false, inbox }))),
        observeCaretaker(uid, (caretaking) => setCaring({ uid, caretaking })),
      ];
    });
    return () => {
      cancelled = true;
      stops.forEach((stop) => stop());
    };
  }, [uid]);

  const markRead = useCallback(
    async (ids: string[]) => {
      if (repo && uid && ids.length > 0) await repo.markInboxRead(uid, ids);
    },
    [repo, uid],
  );

  const value = useMemo<StayValue>(() => {
    // What was loaded for someone else (before a sign-out or a switch of account) is not this person's.
    const mine = uid !== null && state.uid === uid;
    const stay = mine ? state.stay : null;
    const caretaking = uid !== null && caring?.uid === uid ? caring.caretaking : null;
    return {
      stay,
      loading: !ready || (uid !== null && !(mine && state.loaded)),
      living: stay !== null && !stayEnded(stay),
      caretaker: caretaking?.role === "working",
      caretaking: caretaking?.role ?? "none",
      caredPlaces: caretaking?.places ?? 0,
      caretakingLoaded: ready && (uid === null || caretaking !== null),
      repo: uid ? repo : null,
      inbox: mine ? state.inbox : null,
      markRead,
    };
  }, [ready, uid, state, caring, repo, markRead]);

  return <StayCtx.Provider value={value}>{children}</StayCtx.Provider>;
}
