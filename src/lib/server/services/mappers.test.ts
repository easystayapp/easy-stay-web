import { expect, test } from "vitest";
import { makeProperty, makeUser } from "@/test/factories";
import { VISIT_SLOT_OPTIONS } from "@/lib/manage/models";
import { toCard, toDetail } from "./mappers";

test("toCard marks featured listings", () => {
  expect(toCard(makeProperty({ featuredUntil: new Date(Date.now() + 86_400_000) })).featured).toBe(true);
  expect(toCard(makeProperty()).featured).toBe(false);
});

test("an expired featuredUntil is not featured", () => {
  expect(toCard(makeProperty({ featuredUntil: new Date(Date.now() - 1000) })).featured).toBe(false);
});

test("a listing with no visit times offers every time from 8 am to 8 pm", () => {
  const detail = (visitSlots?: string[]) =>
    toDetail(makeProperty({ id: "p", visitSlots }), makeUser("o1", true), null, { ownerRating: null, ratingCount: 0, listings: 1 }, null).visitSlots;
  expect(detail()).toEqual([...VISIT_SLOT_OPTIONS]);
  expect(detail([])).toEqual([...VISIT_SLOT_OPTIONS]);
  expect(detail(["16-18"])).toEqual(["16-18"]);
});
