/** The rent filter's arithmetic, apart from its slider and boxes (see ./filters-panel). */

/** The top of the slider's track. Only the thumb resting there means "no maximum". */
export const RENT_MAX = 50_000;
export const RENT_STEP = 500;

/**
 * The filter for a minimum and a maximum: a reversed pair is swapped and a minimum of 0 is no
 * minimum. The maximum is kept as given, however high: a typed ₹50,000 or ₹80,000 is a limit.
 * (What the slider's top position means is settled before, by `sliderMax`.)
 */
export function rentFilter(min: number | null, max: number | null): { minRent: number | null; maxRent: number | null } {
  if (min != null && max != null && min > max) [min, max] = [max, min];
  return { minRent: min && min > 0 ? min : null, maxRent: max };
}

/**
 * The maximum a slider position stands for. At the top of the track that is "no limit", unless a
 * higher maximum was typed (the track can't show it, so the thumb sits at the top): then it stays.
 */
export function sliderMax(thumb: number, typed: number | null): number | null {
  if (thumb < RENT_MAX) return thumb;
  return typed != null && typed >= RENT_MAX ? typed : null;
}
