/**
 * QR links: easystay.in/qr/{code}. A code is printed first and pointed at a property later, so it
 * says nothing about the property and is not its website link (/properties/{name}).
 */

/** No 0/o, 1/i/l: a code is also read off a board and typed. */
export const QR_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const QR_CODE_LENGTH = 10;
const QR_CODE_RE = new RegExp(`^[${QR_ALPHABET}]{${QR_CODE_LENGTH}}$`);

/** Codes made in one go: eight A4 sheets of stickers. */
export const QR_BATCH_MAX = 96;

export const qrPath = (code: string) => `/qr/${code}`;

/** The code in what was typed or pasted: the code itself, in any case, or its whole link. Null when it is neither. */
export function parseQrCode(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  const code = /\/qr\/([^/?#]+)/.exec(s)?.[1] ?? s;
  return QR_CODE_RE.test(code) ? code : null;
}
