import { expect, test } from "vitest";
import { upperMeridiem } from "./format";

test("en-IN timestamps show AM/PM in capitals", () => {
  expect(upperMeridiem("12 Dec, 10:42 am")).toBe("12 Dec, 10:42 AM");
  expect(upperMeridiem("12 Dec 2026, 9:05\u202fpm")).toBe("12 Dec 2026, 9:05\u202fPM");
  expect(upperMeridiem(new Date(0).toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }))).toMatch(/5:30\sAM$/);
});

test("leaves words and capitals alone", () => {
  expect(upperMeridiem("12 Dec, 10:42 AM")).toBe("12 Dec, 10:42 AM");
  expect(upperMeridiem("Amsterdam ham, 2 pmc")).toBe("Amsterdam ham, 2 pmc");
});
