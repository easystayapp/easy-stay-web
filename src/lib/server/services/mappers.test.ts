import { expect, test } from "vitest";
import { makeProperty } from "@/test/factories";
import { toCard } from "./mappers";

test("toCard marks featured listings", () => {
  expect(toCard(makeProperty({ featuredUntil: new Date(Date.now() + 86_400_000) })).featured).toBe(true);
  expect(toCard(makeProperty()).featured).toBe(false);
});

test("an expired featuredUntil is not featured", () => {
  expect(toCard(makeProperty({ featuredUntil: new Date(Date.now() - 1000) })).featured).toBe(false);
});
