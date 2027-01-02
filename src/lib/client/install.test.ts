import { expect, test } from "vitest";
import { installWay, offerInstall } from "./install";

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 0, 2);
const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const SAFARI_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const CHROME_IOS = SAFARI_IOS.replace("Version/17.5", "CriOS/126.0.6478.54");
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

test("each phone is told apart; a computer isn't offered the install", () => {
  expect(installWay(CHROME_ANDROID, false)).toBe("android");
  expect(installWay(SAFARI_IOS, false)).toBe("ios-safari");
  expect(installWay(CHROME_IOS, false)).toBe("ios-other");
  expect(installWay(MAC, false)).toBeNull();
});

test("not offered where it's already open as an app, or can't be installed from", () => {
  expect(installWay(CHROME_ANDROID, true)).toBeNull();
  expect(installWay(SAFARI_IOS, true)).toBeNull();
  expect(installWay(`${SAFARI_IOS} Instagram 337.0.0.27.103`, false)).toBeNull();
  expect(installWay(CHROME_ANDROID.replace("Pixel 8)", "Pixel 8; wv)"), false)).toBeNull();
});

test("offered to a newcomer, then left alone for 30 days once dismissed", () => {
  expect(offerInstall(null, false, NOW)).toBe(true);
  expect(offerInstall(String(NOW - DAY), false, NOW)).toBe(false);
  expect(offerInstall(String(NOW - DAY), true, NOW)).toBe(false);
  expect(offerInstall(String(NOW - 31 * DAY), false, NOW)).toBe(true);
  expect(offerInstall("nonsense", false, NOW)).toBe(true);
});

test("once installed it isn't offered, unless the browser says it can be installed again (it was removed)", () => {
  expect(offerInstall("installed", false, NOW)).toBe(false);
  expect(offerInstall("installed", true, NOW)).toBe(true);
});
