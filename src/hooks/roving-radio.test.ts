import { describe, expect, it } from "vitest";
import { nextRadioIndex, radioTabStop } from "./roving-radio";

const all = [true, true, true, true];

describe("arrow keys in a hand-made radio group", () => {
  it("move to the next and previous option, wrapping at the ends", () => {
    expect(nextRadioIndex(all, 0, "ArrowRight")).toBe(1);
    expect(nextRadioIndex(all, 0, "ArrowDown")).toBe(1);
    expect(nextRadioIndex(all, 3, "ArrowRight")).toBe(0);
    expect(nextRadioIndex(all, 0, "ArrowLeft")).toBe(3);
    expect(nextRadioIndex(all, 2, "ArrowUp")).toBe(1);
  });

  it("skip options that can't be chosen", () => {
    expect(nextRadioIndex([true, false, false, true], 0, "ArrowRight")).toBe(3);
    expect(nextRadioIndex([false, true, false, true], 1, "ArrowLeft")).toBe(3);
  });

  it("start from the first or last option when nothing is chosen yet", () => {
    expect(nextRadioIndex([false, true, true], -1, "ArrowRight")).toBe(1);
    expect(nextRadioIndex([true, true, false], -1, "ArrowLeft")).toBe(1);
  });

  it("jump to the ends with Home and End", () => {
    expect(nextRadioIndex([false, true, true, false], 2, "Home")).toBe(1);
    expect(nextRadioIndex([false, true, true, false], 1, "End")).toBe(2);
  });

  it("leave other keys, and a group with nothing to choose, alone", () => {
    expect(nextRadioIndex(all, 1, "Enter")).toBeNull();
    expect(nextRadioIndex(all, 1, "Tab")).toBeNull();
    expect(nextRadioIndex([false, false], 0, "ArrowRight")).toBeNull();
    expect(nextRadioIndex([], -1, "ArrowRight")).toBeNull();
  });
});

describe("the one tab stop of a radio group", () => {
  it("is the chosen option", () => {
    expect(radioTabStop(all, 2)).toBe(2);
  });
  it("is the first option that can be chosen when none is, or the chosen one can't be", () => {
    expect(radioTabStop([false, true, true], -1)).toBe(1);
    expect(radioTabStop([true, false, true], 1)).toBe(0);
  });
  it("is nothing when no option can be chosen", () => {
    expect(radioTabStop([false, false], -1)).toBe(-1);
  });
});
