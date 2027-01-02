import { expect, test } from "vitest";
import { inAppBrowser, iosHomeScreenApp } from "./in-app-browser";

const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const SAFARI_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

test("a real browser is not an in-app browser", () => {
  expect(inAppBrowser(CHROME_ANDROID)).toBeNull();
  expect(inAppBrowser(SAFARI_IOS)).toBeNull();
  expect(inAppBrowser("")).toBeNull();
});

test("Instagram and Facebook's built-in browsers are named", () => {
  expect(inAppBrowser(`${SAFARI_IOS.replace(" Safari/604.1", "")} Instagram 337.0.0.27.103 (iPhone15,2; iOS 17_5)`)).toBe("Instagram");
  expect(inAppBrowser("Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.0;]")).toBe("Facebook");
});

test("an unnamed Android web view is still caught", () => {
  expect(inAppBrowser("Mozilla/5.0 (Linux; Android 13; RMX3085 Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36")).toBe("this app");
});

test("the site opened from an iPhone's home screen is told apart from a Safari tab and other browsers", () => {
  expect(iosHomeScreenApp({ standalone: true })).toBe(true);
  expect(iosHomeScreenApp({ standalone: false })).toBe(false);
  expect(iosHomeScreenApp({})).toBe(false);
});
