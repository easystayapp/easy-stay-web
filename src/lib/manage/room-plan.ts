/**
 * What the add-room form starts with, from the floor plan the owner laid out (buildings.floors)
 * and the rooms already added. The phone app prefills only the count (the rooms a floor still
 * misses); the number to start from is the web's own help, so nothing here is stored.
 */

/** How many rooms a floor still misses: planned less added, and at least 1 (also with no plan). */
export const roomsMissing = (planned: number | undefined, added: number) => Math.max(1, (planned ?? 0) - added);

const same = (s: string) => s.trim().toLowerCase();
const NUMBERED = /^(.*?)(\d{1,9})$/;

/**
 * The first free number for a new room on `floor`. It follows the highest number already used on
 * that floor ("A-09" → "A-10"); a floor with no rooms yet starts at floor × 100 + 1 ("001", "101",
 * "1201"). Numbers used anywhere in the property (`taken`) are skipped. Empty when the floor's
 * rooms aren't numbered ("Villa"), where there is nothing to continue.
 */
export function nextRoomNumber(floor: number, onFloor: string[], taken: string[], count = 1): string {
  const used = new Set(taken.map(same));
  let prefix = "";
  let n = floor * 100;
  let width = 3;
  if (onFloor.length > 0) {
    const numbered = onFloor.flatMap((x) => {
      const m = NUMBERED.exec(x.trim());
      return m ? [{ prefix: m[1], n: parseInt(m[2], 10), width: m[2].length }] : [];
    });
    if (numbered.length === 0) return "";
    const top = numbered.reduce((a, b) => (b.n > a.n ? b : a));
    ({ prefix, n, width } = top);
  }
  // A property holds a few hundred rooms at most, so a free number is always close.
  // `count` rooms are numbered on from the first, so the whole run has to be free.
  const at = (i: number) => `${prefix}${String(n + i).padStart(width, "0")}`;
  for (let i = 1; i <= 1000; i++) {
    if (Array.from({ length: Math.max(1, count) }, (_, k) => at(i + k)).every((x) => !used.has(same(x)))) return at(i);
  }
  return "";
}
