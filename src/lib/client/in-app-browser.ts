/**
 * Links opened from Instagram, Facebook and similar apps load in the app's own built-in browser.
 * Google refuses to sign people in there ("disallowed_useragent"), and popups often don't open at
 * all, so the login screen tells people to open the page in their real browser instead of letting
 * the button fail without a reason.
 */
const APPS: [name: string, pattern: RegExp][] = [
  ["Instagram", /Instagram/i],
  ["Facebook", /FBAN|FBAV|FB_IAB|FBIOS/],
  ["Messenger", /MessengerForiOS|Orca-Android/],
  ["LinkedIn", /LinkedInApp/i],
  ["Snapchat", /Snapchat/i],
  ["X", /Twitter/i],
  ["Line", /\bLine\//],
  ["WeChat", /MicroMessenger/i],
];

/**
 * The site opened from an iPhone's home screen as its own window (Safari's `navigator.standalone`; no
 * other browser has it). Firebase can't follow the Google window from there, so sign-in may never finish.
 */
export function iosHomeScreenApp(nav: object): boolean {
  return "standalone" in nav && nav.standalone === true;
}

/** The app whose built-in browser this is ("Instagram"), "this app" for an unnamed Android web view, or null in a real browser. */
export function inAppBrowser(userAgent: string): string | null {
  for (const [name, pattern] of APPS) if (pattern.test(userAgent)) return name;
  // Android web views say "; wv)"; Chrome Custom Tabs (which do work) don't.
  return /; wv\)/.test(userAgent) ? "this app" : null;
}
