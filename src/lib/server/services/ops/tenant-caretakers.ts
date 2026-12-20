/**
 * People who are both a caretaker and a tenant, which the app no longer allows: a tenant can't
 * accept a caretaker invite, and a caretaker can't join a stay. Anyone who was already both before
 * that rule is found here, for `npm run report:tenant-caretakers`. Reads plain documents and
 * changes nothing.
 *
 *   caretaker  a key in buildings/{id}.members with the value "caretaker", on a building someone
 *              else owns. Paused (the owner's teamUntil has passed) still counts. memberNames is
 *              never read: it keeps the names of caretakers who were removed.
 *   tenant     a tenancies doc with linkedUid == uid and leftAt null (a stay that hasn't ended).
 */

/** The fields needed from buildings/{id}. */
export type CaretakerBuilding = { id: string; ownerId?: unknown; name?: unknown; members?: unknown; teamUntil?: unknown };
/** The fields needed from tenancies/{id}. */
export type StayDoc = { id: string; buildingId?: unknown; linkedUid?: unknown; leftAt?: unknown };

export interface CaretakingOf {
  buildingId: string;
  building: string;
  ownerId: string;
  /** The owner's plan no longer lets caretakers work here (teamUntil missing or passed). */
  paused: boolean;
}

export interface LiveStayOf {
  tenancyId: string;
  buildingId: string;
  building: string;
  /** The stay is in a building this person also caretakes. */
  sameBuilding: boolean;
}

export interface TenantCaretaker {
  uid: string;
  caretakes: CaretakingOf[];
  stays: LiveStayOf[];
  /** Every building they caretake is paused. */
  paused: boolean;
  /** At least one live stay is in a building they caretake. */
  sameBuilding: boolean;
}

/** Epoch ms from a number or a Firestore Timestamp; null otherwise. */
function ms(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && "toMillis" in v && typeof (v as { toMillis: unknown }).toMillis === "function")
    return (v as { toMillis: () => number }).toMillis();
  return null;
}
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Everyone listed as a caretaker on a building they don't own, paused included. */
export function caretakersOf(buildings: CaretakerBuilding[], now: number): Map<string, CaretakingOf[]> {
  const out = new Map<string, CaretakingOf[]>();
  for (const b of buildings) {
    const members = b.members && typeof b.members === "object" ? (b.members as Record<string, unknown>) : {};
    const ownerId = str(b.ownerId);
    const paused = (ms(b.teamUntil) ?? 0) <= now;
    for (const [uid, role] of Object.entries(members)) {
      if (role !== "caretaker" || !uid || uid === ownerId) continue;
      const list = out.get(uid) ?? [];
      list.push({ buildingId: b.id, building: str(b.name) || b.id, ownerId, paused });
      out.set(uid, list);
    }
  }
  return out;
}

/**
 * Every person who caretakes (paused included) and also has a stay that hasn't ended, sorted with
 * same-building cases first. `buildings` must hold every building, so stays can be named; a stay
 * whose building isn't there is named by its id.
 */
export function tenantCaretakers(buildings: CaretakerBuilding[], tenancies: StayDoc[], now: number): TenantCaretaker[] {
  const caretakers = caretakersOf(buildings, now);
  const names = new Map(buildings.map((b) => [b.id, str(b.name) || b.id]));
  const stays = new Map<string, StayDoc[]>();
  for (const t of tenancies) {
    const uid = str(t.linkedUid);
    if (!uid || t.leftAt != null || !caretakers.has(uid)) continue;
    stays.set(uid, [...(stays.get(uid) ?? []), t]);
  }
  const out: TenantCaretaker[] = [];
  for (const [uid, live] of stays) {
    const caretakes = caretakers.get(uid)!;
    const cared = new Set(caretakes.map((c) => c.buildingId));
    const rows = live.map((t) => {
      const buildingId = str(t.buildingId);
      return { tenancyId: t.id, buildingId, building: names.get(buildingId) ?? (buildingId || "?"), sameBuilding: cared.has(buildingId) };
    });
    out.push({ uid, caretakes, stays: rows, paused: caretakes.every((c) => c.paused), sameBuilding: rows.some((s) => s.sameBuilding) });
  }
  return out.sort((a, b) => Number(b.sameBuilding) - Number(a.sameBuilding) || a.uid.localeCompare(b.uid));
}
