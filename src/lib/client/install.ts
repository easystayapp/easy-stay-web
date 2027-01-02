import { inAppBrowser } from "./in-app-browser";

/** How this phone keeps the site on its home screen: Android can be asked; on an iPhone the person does it from the Share menu. */
export type InstallWay = "android" | "ios-safari" | "ios-other";

/** Chrome's event (not in TypeScript's DOM types): kept, it opens the install dialog once. */
export interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    esInstall?: InstallPrompt | null;
  }
}

/** Fired on `window` when `esInstall` or the saved answer changes. */
export const INSTALL_EVENT = "es:install";

/**
 * Runs in the page's HTML: the browser can offer the install before React has loaded, and only once
 * per page. Preventing it also keeps Chrome's own banner from doubling the site's card.
 */
export const INSTALL_SCRIPT = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.esInstall=e;dispatchEvent(new Event("${INSTALL_EVENT}"))})`;

/** Null where there is nothing to offer: a computer, the installed app itself, or another app's built-in browser. */
export function installWay(userAgent: string, openedAsApp: boolean): InstallWay | null {
  if (openedAsApp || inAppBrowser(userAgent)) return null;
  if (/Android/i.test(userAgent)) return "android";
  if (!/iPhone|iPod/.test(userAgent)) return null;
  return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(userAgent) ? "ios-other" : "ios-safari";
}

const QUIET_MS = 30 * 86_400_000;
export const INSTALLED = "installed";

/**
 * Whether to bring it up unasked. `saved` is this device's last answer: when it was dismissed (ms), or
 * INSTALLED. Chrome only offers a prompt while the site isn't installed, so `canPrompt` overrules that.
 */
export function offerInstall(saved: string | null, canPrompt: boolean, now: number): boolean {
  if (saved === null) return true;
  if (saved === INSTALLED) return canPrompt;
  const at = Number(saved);
  return !Number.isFinite(at) || now - at > QUIET_MS;
}
