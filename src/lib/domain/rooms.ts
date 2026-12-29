/**
 * Rooms of one property. Each room or flat an owner puts online from Rooms & beds is its own
 * listing, named "{property} · Room 102". Seekers see the property once: one card, and one
 * page, which shows one of its rooms without naming it.
 */
import type { Property } from "./types";

type Named = Pick<Property, "unitId" | "title">;

/** The property and room of a room's listing; null for a listing that stands alone. */
export function roomOf(p: Named): { property: string; room: string } | null {
  if (!p.unitId) return null;
  const at = p.title.lastIndexOf(" · ");
  if (at <= 0) return null;
  const room = p.title.slice(at + 3).trim();
  return room ? { property: p.title.slice(0, at).trim(), room } : null;
}

/** What seekers call the listing: the property's name, without the room. */
export const propertyName = (p: Named) => roomOf(p)?.property ?? p.title;

/** The same for every room of one property (one owner, one name, one area); unique for other listings. */
export function propertyKey(p: Named & Pick<Property, "id" | "ownerId" | "location">): string {
  const r = roomOf(p);
  return r ? `${p.ownerId}|${r.property.toLowerCase()}|${p.location.locality.toLowerCase()}` : `id:${p.id}`;
}

/** The rooms behind one card. */
export interface RoomsSummary {
  /** Rooms (or flats) of the property in this list. */
  count: number;
  rentFrom: number;
  rentTo: number;
}

/**
 * One listing per property, in the order given: the first room of each property stands for it
 * (so the sort chosen still decides the order). `rooms` has an entry, by that listing's id, for
 * every property whose listings are rooms.
 */
export function collapseRooms<T extends Named & Pick<Property, "id" | "ownerId" | "location" | "rent">>(sorted: T[]): { items: T[]; rooms: Map<string, RoomsSummary> } {
  const items: T[] = [];
  const rooms = new Map<string, RoomsSummary>();
  const first = new Map<string, string>();
  for (const p of sorted) {
    if (!roomOf(p)) {
      items.push(p);
      continue;
    }
    const key = propertyKey(p);
    const lead = first.get(key);
    const sum = lead ? rooms.get(lead) : undefined;
    if (sum) {
      sum.count += 1;
      sum.rentFrom = Math.min(sum.rentFrom, p.rent);
      sum.rentTo = Math.max(sum.rentTo, p.rent);
    } else {
      first.set(key, p.id);
      rooms.set(p.id, { count: 1, rentFrom: p.rent, rentTo: p.rent });
      items.push(p);
    }
  }
  return { items, rooms };
}
