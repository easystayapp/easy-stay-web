"use client";

/**
 * Whether the signed-in person looks after a place for its owner, for the public site's menus
 * (the Manage dashboard reads the buildings themselves, in `observeCaretaking`). Loaded with the
 * My Stay code, only once someone is signed in.
 */
import { FieldPath, collection, onSnapshot, query, where } from "firebase/firestore";
import { firestoreDb } from "@/lib/client/firebase";
import type { OwnerStatus } from "@/lib/domain/owner";

/** The fields this needs from buildings/{id}: whose it is, and until when caretakers may work. */
export type CaredBuilding = { ownerId: unknown; teamUntil: unknown };

/**
 * Someone caretakes when an owner other than themselves added them (`members.<uid>`) and that owner's
 * trial or Pro plan still lets caretakers work (`teamUntil`, which the rules check too).
 */
export function caretakesAny(buildings: CaredBuilding[], uid: string, now: number): boolean {
  return buildings.some((b) => b.ownerId !== uid && typeof b.teamUntil === "number" && b.teamUntil > now);
}

/**
 * Where someone stands as a caretaker: "working" while at least one owner's plan lets them work,
 * "paused" when they are listed but every such plan has lapsed, "none" when no other owner lists
 * them. Paused is still a caretaker: the role shows, and they can't link a stay as a tenant.
 */
export type CaretakerRole = "none" | "working" | "paused";

/** Their role and how many places (of other owners) list them as caretaker, paused ones included. */
export interface Caretaking {
  role: CaretakerRole;
  places: number;
}

export const NOT_CARETAKING: Caretaking = { role: "none", places: 0 };

/** `buildings`: the ones whose `members.<uid>` is "caretaker" (their own don't count). */
export function caretakingOf(buildings: CaredBuilding[], uid: string, now: number): Caretaking {
  const places = buildings.filter((b) => b.ownerId !== uid).length;
  if (places === 0) return NOT_CARETAKING;
  return { role: caretakesAny(buildings, uid, now) ? "working" : "paused", places };
}

/** Calls `onData` with where `uid` stands as a caretaker, kept current; not one on any error. */
export function observeCaretaker(uid: string, onData: (caretaking: Caretaking) => void): () => void {
  return onSnapshot(
    query(collection(firestoreDb(), "buildings"), where(new FieldPath("members", uid), "==", "caretaker")),
    (s) => onData(caretakingOf(s.docs.map((d) => d.data() as CaredBuilding), uid, Date.now())),
    () => onData(NOT_CARETAKING),
  );
}

/** What the public site calls the signed-in person, highest first: an owner, a caretaker, a tenant or a seeker. */
export type SiteRole = "owner" | "pendingOwner" | "caretaker" | "tenant" | "seeker";

/**
 * Their role on the public site. Approved owners (owner tools on or off) come first: an owner may
 * also look after someone else's place. A caretaker, paused or not, comes before an owner request
 * still waiting, and both before a tenant (someone is never both, but older accounts may be).
 */
export function siteRole(p: { ownerStatus: OwnerStatus; ownerToolsOn: boolean; caretaker: CaretakerRole; living: boolean }): SiteRole {
  if (p.ownerToolsOn || p.ownerStatus === "approved") return "owner";
  if (p.caretaker !== "none") return "caretaker";
  if (p.ownerStatus === "pending") return "pendingOwner";
  if (p.living) return "tenant";
  return "seeker";
}

/** The role in capitals, as the profile shows it. */
export function siteRoleLabel(role: SiteRole, caretaker: CaretakerRole): string {
  switch (role) {
    case "owner":
      return "OWNER";
    case "pendingOwner":
      return "OWNER · VERIFICATION PENDING";
    case "caretaker":
      return caretaker === "paused" ? "CARETAKER · PAUSED" : "CARETAKER";
    case "tenant":
      return "TENANT";
    default:
      return "SEEKER";
  }
}
