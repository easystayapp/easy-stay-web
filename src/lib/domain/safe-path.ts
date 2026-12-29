/**
 * Where to send someone after they sign in. The address comes from the link they followed
 * (`?next=…`), so anyone can write it: only a path on this site is taken, and anything else goes
 * home. Otherwise a link to our own login page could hand people on to another site.
 */

/** ASCII and C1 control characters: tab and newline among them, which browsers drop from a URL before reading it. */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** Stands for this site when checking that an address stays on it. */
const BASE = "https://x.invalid";

function unsafe(text: string): boolean {
  // A backslash reads as "/" to a browser, so "/\evil.example" is "//evil.example": another site.
  return text.includes("\\") || CONTROL.test(text);
}

/** `value` if it is a path on this site ("/profile?tab=saved"); otherwise "/". */
export function safeInternalPath(value: string | null): string {
  if (!value || value[0] !== "/" || value.startsWith("//")) return "/";
  if (unsafe(value)) return "/";
  try {
    // The same characters, hidden as %5C, %09, %0A…
    if (unsafe(decodeURIComponent(value))) return "/";
    if (new URL(value, BASE).origin !== BASE) return "/";
  } catch {
    return "/"; // not valid percent-encoding, or not an address at all
  }
  return value;
}
