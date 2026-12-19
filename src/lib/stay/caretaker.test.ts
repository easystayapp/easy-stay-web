import { expect, test } from "vitest";
import { caretakesAny } from "./caretaker";

const now = 1_000_000;

test("caretakes while another owner's plan lets caretakers work", () => {
  expect(caretakesAny([{ ownerId: "o1", teamUntil: now + 1 }], "me", now)).toBe(true);
});

test("not when every place is paused, missing its end, or their own", () => {
  expect(caretakesAny([], "me", now)).toBe(false);
  expect(caretakesAny([{ ownerId: "o1", teamUntil: now }], "me", now)).toBe(false);
  expect(caretakesAny([{ ownerId: "o1", teamUntil: undefined }], "me", now)).toBe(false);
  expect(caretakesAny([{ ownerId: "me", teamUntil: now + 1 }], "me", now)).toBe(false);
});
