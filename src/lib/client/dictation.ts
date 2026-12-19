/**
 * Pure helpers for voice typing (the browser's Web Speech API): how spoken words join the text
 * already in a field, and what to tell the person when the recogniser fails.
 */

/** One recognition result as the browser gives it: its best guess first, and whether it is settled. */
export interface SpokenResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: { readonly transcript: string };
}

/** Squeezes the runs of spaces and line breaks the recogniser leaves between phrases. */
export function tidySpeech(spoken: string): string {
  return spoken.replace(/\s+/g, " ").trim();
}

/**
 * Adds spoken words after what the field already holds: a space between them (none after a space
 * or a new line), a capital letter when they start a sentence or a line, and cut to the field's `maxLength`.
 */
export function appendDictation(base: string, spoken: string, maxLength?: number): string {
  const said = tidySpeech(spoken);
  let next = base;
  if (said) {
    const startsSentence = /(^|[.!?\n])\s*$/.test(base);
    const piece = startsSentence ? said[0].toUpperCase() + said.slice(1) : said;
    next = base === "" || /\s$/.test(base) ? base + piece : `${base} ${piece}`;
  }
  return maxLength !== undefined && maxLength >= 0 ? next.slice(0, maxLength) : next;
}

/**
 * The words heard from result `from` on, and `settled`: how many results from the start are final
 * (the browser never changes those again, so they can be counted as written).
 */
export function readResults(results: ArrayLike<SpokenResult>, from = 0): { text: string; settled: number } {
  const parts: string[] = [];
  let settled = 0;
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.isFinal && settled === i) settled = i + 1;
    if (i >= from && r.length > 0) parts.push(r[0].transcript);
  }
  return { text: tidySpeech(parts.join(" ")), settled };
}

/** What to tell the person for a recogniser error code, or null to stop without a word (silence, a cancel). */
export function dictationProblem(code: string): string | null {
  switch (code) {
    case "not-allowed":
      return "Allow microphone access to dictate.";
    case "service-not-allowed":
      return "Voice typing is turned off in this browser.";
    case "audio-capture":
      return "No microphone found. Connect one to dictate.";
    case "network":
      return "Voice typing needs an internet connection.";
    case "language-not-supported":
      return "Voice typing isn’t available for this language here.";
    default:
      return null;
  }
}
