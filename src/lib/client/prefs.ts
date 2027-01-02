"use client";

/** Per-device conveniences kept in localStorage (never source-of-truth data). */

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* storage unavailable (private mode) */
  }
};

export function deviceId(): string {
  let id = read("es.device");
  if (!id) {
    id = crypto.randomUUID();
    write("es.device", id);
  }
  return id;
}

/** Last known "owner tools on" state, so the profile skeleton can draw the right layout before login resolves. */
export function ownerHint(): boolean {
  return read("es.owner") === "1";
}
export function storeOwnerHint(on: boolean) {
  write("es.owner", on ? "1" : "0");
}

/**
 * The chosen city also goes in a cookie, so the pages the server renders per request (search
 * results) can start from it instead of the default city. Same name in
 * src/app/(site)/properties/(results)/page.tsx.
 */
export const CITY_COOKIE = "easystay_city";
const CITY_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

/** The `document.cookie` line that remembers `city` for a year. */
export function cityCookie(city: string): string {
  return `${CITY_COOKIE}=${encodeURIComponent(city)}; Max-Age=${CITY_COOKIE_MAX_AGE}; Path=/; SameSite=Lax`;
}

/** The city in a Cookie header (or `document.cookie`), or null. */
export function cityFromCookie(header: string | null | undefined): string | null {
  for (const part of (header ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== CITY_COOKIE) continue;
    try {
      return decodeURIComponent(rest.join("=")) || null;
    } catch {
      return null;
    }
  }
  return null;
}

export function storedCity(): string | null {
  return read("es.city");
}
export function storeCity(city: string) {
  write("es.city", city);
  try {
    document.cookie = cityCookie(city);
  } catch {
    /* no document (server render) or cookies blocked: this device's storage still has it */
  }
}
/** Copies a city remembered before the cookie existed into it. */
export function syncCityCookie(city: string) {
  try {
    if (cityFromCookie(document.cookie) !== city) document.cookie = cityCookie(city);
  } catch {
    /* cookies blocked */
  }
}

export interface RecentSearch {
  label: string;
  query: string;
}

export function recentSearches(): RecentSearch[] {
  try {
    const v = JSON.parse(read("es.recent") ?? "[]");
    return Array.isArray(v) ? v.slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function addRecentSearch(s: RecentSearch) {
  const next = [s, ...recentSearches().filter((r) => r.query !== s.query)].slice(0, 6);
  write("es.recent", JSON.stringify(next));
}

export function clearRecentSearches() {
  write("es.recent", null);
}

/** This device's answer to "install the site" (lib/client/install.ts): when it was dismissed, or "installed". */
export function installAnswer(): string | null {
  return read("es.install");
}
export function storeInstallAnswer(answer: string) {
  write("es.install", answer);
}

export function welcomeSeen(): boolean {
  return read("es.welcomed") === "1";
}
export function markWelcomeSeen() {
  write("es.welcomed", "1");
}
