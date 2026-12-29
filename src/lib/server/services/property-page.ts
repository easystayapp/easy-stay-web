/**
 * Which room's page stands for a whole property (a PG or a building of flats). The property has no
 * page of its own: the page of any room that is online shows all of it. Used by the property's
 * website link (slugs.ts) and by its QR codes (ops/qr-codes.ts), so both open the same room.
 */
import { effectiveStatus } from "@/lib/domain/listing";
import type { PropertySafety } from "@/lib/domain/ops";
import type { Property } from "@/lib/domain/types";
import { PATHS, type Repositories } from "../repositories/types";

/** More rooms than a building may have (field-buildings MAX_ROOMS). */
const ROOMS_MAX = 350;

/**
 * The listings of a building's rooms, whatever their state. Building, room and listing must all have
 * the same owner: people edit their own room records, and one naming someone else's building or
 * listing must not open under this property's name. None once the building is deleted.
 */
export async function roomListings(repos: Repositories, buildingId: string): Promise<Property[]> {
  const [building, rooms] = await Promise.all([
    repos.docs<{ id: string; ownerId?: unknown }>("buildings").get(buildingId),
    repos.docs<{ id: string; ownerId?: unknown; listingId?: unknown }>("units").query({ where: [["buildingId", "==", buildingId]], limit: ROOMS_MAX }),
  ]);
  const ownerId = building?.ownerId;
  if (typeof ownerId !== "string" || !ownerId) return [];
  const ids = new Set(rooms.flatMap((r) => (r.ownerId === ownerId && typeof r.listingId === "string" && r.listingId ? [r.listingId] : [])));
  const listings = ids.size ? await repos.properties.getMany([...ids]) : [];
  return listings.filter((l) => l.ownerId === ownerId);
}

/** The listing to open now (null: none has a public page), and whether EasyStay took any of them down. */
export async function pickOpen(repos: Repositories, listings: Property[]): Promise<{ open: Property | null; stopped: boolean }> {
  const safety = listings.length ? await repos.docs<PropertySafety>(PATHS.safety).getMany(listings.map((x) => x.id)) : [];
  const hidden = new Set(safety.filter((x) => x.hidden).map((x) => x.id));
  const stopped = (x: Property) => x.adminBlocked || hidden.has(x.id);
  const now = new Date();
  // A rented room keeps its page ("Sold out"), so a full building still opens. Paused and expired ones have none.
  // A room to let before a rented one, and always the same room while it stays so.
  const rented = (x: Property) => Number(x.status === "rented");
  const open = listings
    .filter((x) => ["active", "rented"].includes(effectiveStatus(x, now)) && !stopped(x))
    .sort((x, y) => rented(x) - rented(y) || x.id.localeCompare(y.id))[0];
  return { open: open ?? null, stopped: listings.some(stopped) };
}
