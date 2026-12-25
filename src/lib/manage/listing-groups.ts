import { unitName } from "./models";
import type { Dashboard } from "./views";

/** A listing as the grouping needs it. */
interface Groupable {
  id: string;
  title: string;
  /** Follows a room or flat in Rooms & beds. */
  managedInApp: boolean;
  /** "Room 102" when the server has already split the name: `title` is then the property's. */
  room?: string | null;
}

export interface ListingGroup<L> {
  key: string;
  /** The property's name; null for a listing that stands alone (it has no rooms under it). */
  name: string | null;
  rows: { l: L; room: string | null }[];
}

/**
 * The owner's listings, one entry per property: a room's listing goes under its property, by the
 * room's name. A group sits where its first listing was, so the order given is kept. Until the
 * rooms have loaded, the property and room are read from the title ("{property} · {room}").
 */
export function groupListings<L extends Groupable>(items: L[], d: Pick<Dashboard, "buildings"> | null): ListingGroup<L>[] {
  const place = new Map<string, { key: string; name: string; room: string }>();
  for (const b of d?.buildings ?? []) {
    for (const u of b.units) {
      if (u.unit.listingId) place.set(u.unit.listingId, { key: `b:${b.building.id}`, name: b.building.name, room: unitName(u.unit) });
    }
  }
  const fromTitle = (l: L) => {
    if (l.room) return { key: `t:${l.title}`, name: l.title, room: l.room };
    const at = l.title.lastIndexOf(" · ");
    if (at <= 0) return null;
    const name = l.title.slice(0, at);
    return { key: `t:${name}`, name, room: l.title.slice(at + 3) };
  };

  const groups: ListingGroup<L>[] = [];
  const byKey = new Map<string, ListingGroup<L>>();
  for (const l of items) {
    const p = l.managedInApp ? (place.get(l.id) ?? fromTitle(l)) : null;
    if (!p) {
      groups.push({ key: `l:${l.id}`, name: null, rows: [{ l, room: null }] });
      continue;
    }
    let g = byKey.get(p.key);
    if (!g) {
      g = { key: p.key, name: p.name, rows: [] };
      byKey.set(p.key, g);
      groups.push(g);
    }
    g.rows.push({ l, room: p.room });
  }
  for (const g of groups) if (g.name !== null) g.rows.sort((a, b) => (a.room ?? "").localeCompare(b.room ?? "", undefined, { numeric: true }));
  return groups;
}
