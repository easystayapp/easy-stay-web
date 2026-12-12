import { expect, test } from "vitest";
import { adminPasswordProblem } from "./password";

test.each(["dev@123456", "Abcdef1!", "long-pass-2026"])("%s is accepted", (p) => expect(adminPasswordProblem(p)).toBeNull());

test.each([
  ["dev@123", "at least 8 characters"],
  ["devdev123", "a symbol"],
  ["dev@dev@dev", "a number"],
  ["1234@5678", "a letter"],
])("%s is refused (%s)", (p, why) => expect(adminPasswordProblem(p)).toContain(why));
