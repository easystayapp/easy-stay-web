/**
 * The note that goes with giving a listing the "Verified by EasyStay" tick: how the place was
 * confirmed. The server refuses the tick without it (400 invalid_input, details.note or
 * details.verifiedNote = "required") and keeps it on the audit entry. Taking the tick off needs none.
 * Plain functions, apart from the field that collects it (tick-note-field.tsx).
 */

/** The most a note holds; the server cuts at the same length. */
export const TICK_NOTE_MAX = 300;

/** Said when the tick is asked for with no note: the server's own words for the same refusal. */
export const TICK_NOTE_NEEDED = "Say how this place was confirmed (a visit, a call with the owner) before giving it the tick.";

/**
 * What a save sends about the tick. `key` is the note's name in that body: "note" where the tick
 * is saved on its own, "verifiedNote" where it rides along with a listing's or a room's fields.
 */
export function tickBody(verified: boolean, note: string, key: "note" | "verifiedNote" = "note"): Record<string, unknown> {
  return verified ? { verified: true, [key]: note.trim().slice(0, TICK_NOTE_MAX) } : { verified: false };
}

/** The message of a refusal that is about the missing note, under either name; null for any other failure. */
export function tickNoteProblem(e: unknown): string | null {
  const err = e as { details?: Record<string, string> | null; message?: string } | null;
  const d = err?.details;
  if (!d || !(d.note || d.verifiedNote)) return null;
  return err?.message || TICK_NOTE_NEEDED;
}
