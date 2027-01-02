/**
 * Sign-in in the same tab, for iPhones and iPads. A sign-in window there is a second tab that can be
 * blocked or lose its way back; the same tab keeps people in the browser they chose, Safari or Chrome.
 *
 * It needs Google's helper pages on the site's own address (next.config.ts passes /__/auth on to
 * Firebase): Safari doesn't let the site read a sign-in kept on firebaseapp.com. So it is on only once
 * NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is the address being visited. Set up as in the README first.
 */
export function signsInHere(nav: { userAgent: string; maxTouchPoints: number }, host: string, authDomain: string | undefined): boolean {
  // An iPad says it is a Mac; no Mac has a touch screen.
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  return ios && !!authDomain && authDomain === host;
}

/** What to do on the way back: open a page, or carry on with the login dialog. */
export interface SignInReturn {
  after?: string;
  dialog?: boolean;
}

const KEY = "es.signin";

/** Remembered for this tab only, while it is away at Google or Apple. */
export function rememberReturn(to: SignInReturn) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(to));
  } catch {
    /* storage unavailable: signed in all the same, without the next step */
  }
}

/** The return being waited for, once; null when this page load isn't one. */
export function takeReturn(): SignInReturn | null {
  try {
    const saved = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return saved ? (JSON.parse(saved) as SignInReturn) : null;
  } catch {
    return null;
  }
}

/** Fails when the person comes Back and the browser shows this page just as they left it, still waiting. */
export function cameBack(): Promise<never> {
  return new Promise((_, reject) => {
    const shown = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      window.removeEventListener("pageshow", shown);
      reject(Object.assign(new Error("Sign-in was cancelled."), { code: "auth/redirect-cancelled-by-user" }));
    };
    window.addEventListener("pageshow", shown);
  });
}
