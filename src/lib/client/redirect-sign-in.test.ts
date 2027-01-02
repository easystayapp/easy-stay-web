import { expect, test } from "vitest";
import { signsInHere } from "./redirect-sign-in";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const SAFARI = { userAgent: `${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, maxTouchPoints: 5 };
const CHROME = { userAgent: `${IPHONE} CriOS/126.0.0.0 Mobile/15E148 Safari/604.1`, maxTouchPoints: 5 };
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36", maxTouchPoints: 5 };
const SITE = "www.easystay.in";

test("iPhones and iPads sign in in the same tab, in Safari and Chrome alike", () => {
  expect(signsInHere(SAFARI, SITE, SITE)).toBe(true);
  expect(signsInHere(CHROME, SITE, SITE)).toBe(true);
  expect(signsInHere({ userAgent: MAC, maxTouchPoints: 5 }, SITE, SITE)).toBe(true); // iPad
});

test("computers and Android keep the sign-in window", () => {
  expect(signsInHere({ userAgent: MAC, maxTouchPoints: 0 }, SITE, SITE)).toBe(false);
  expect(signsInHere(ANDROID, SITE, SITE)).toBe(false);
});

test("nobody does until sign-in is served from the address being visited", () => {
  expect(signsInHere(SAFARI, SITE, "easy-stay.firebaseapp.com")).toBe(false);
  expect(signsInHere(SAFARI, "uat.easystay.in", SITE)).toBe(false);
  expect(signsInHere(SAFARI, SITE, undefined)).toBe(false);
});
