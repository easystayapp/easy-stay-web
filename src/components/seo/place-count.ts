/**
 * How many places a landing page shows. The service's `stats` count listings, and each room of a
 * PG is a listing of its own, while the cards are one per place (a property's rooms share one).
 * So "N places" is counted from the cards. That is exact unless the service cut the list at its
 * cap: then N is "24+", and the breakdown (by type, for women, with food) falls back to the
 * listing counts, the only numbers there are for the places not sent.
 */

/** The most cards the service sends (src/lib/server/services/landing.ts). */
export const CARD_CAP = 24;

interface CountedCard {
  type: string;
  availableFor: string;
  food: boolean;
}
interface ListingCounts {
  count: number;
  pg: number;
  room: number;
  flat: number;
  female: number;
  anyone: number;
  withFood: number;
}

export interface PlaceCounts extends ListingCounts {
  /** There are more places than cards: `count` is a lower bound and the breakdown counts listings. */
  more: boolean;
  /** "7", or "24+". */
  text: string;
}

export function placeCounts(l: { listings: readonly CountedCard[]; stats: ListingCounts }): PlaceCounts {
  const cards = l.listings;
  const more = cards.length >= CARD_CAP && l.stats.count > cards.length;
  const text = `${cards.length}${more ? "+" : ""}`;
  if (more) return { ...pick(l.stats), count: cards.length, more, text };
  const of = (test: (c: CountedCard) => boolean) => cards.filter(test).length;
  return {
    count: cards.length,
    more,
    text,
    pg: of((c) => c.type === "pg"),
    room: of((c) => c.type === "room"),
    flat: of((c) => c.type === "flat"),
    female: of((c) => c.availableFor === "female"),
    anyone: of((c) => c.availableFor === "anyone"),
    withFood: of((c) => c.food),
  };
}

const pick = (s: ListingCounts): ListingCounts => ({ count: s.count, pg: s.pg, room: s.room, flat: s.flat, female: s.female, anyone: s.anyone, withFood: s.withFood });
