import { describe, expect, it } from "vitest";
import { pageWindow } from "./pager";

describe("the results pager", () => {
  it("lists every page when there are few", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(1, 7)).toEqual([1, 2, 3, "gap", 7]);
  });

  it("shows the first and last page and two either side of the current one", () => {
    expect(pageWindow(10, 42)).toEqual([1, "gap", 8, 9, 10, 11, 12, "gap", 42]);
    expect(pageWindow(1, 42)).toEqual([1, 2, 3, "gap", 42]);
    expect(pageWindow(42, 42)).toEqual([1, "gap", 40, 41, 42]);
  });

  it("shows a page instead of a gap that would hide only that page", () => {
    expect(pageWindow(4, 42)).toEqual([1, 2, 3, 4, 5, 6, "gap", 42]);
    expect(pageWindow(39, 42)).toEqual([1, "gap", 37, 38, 39, 40, 41, 42]);
  });

  it("never grows past eleven entries, however many pages there are", () => {
    for (let page = 1; page <= 500; page++) expect(pageWindow(page, 500).length).toBeLessThanOrEqual(11);
  });

  it("copes with a page outside the range", () => {
    expect(pageWindow(99, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(99, 9)).toEqual([1, "gap", 7, 8, 9]);
    expect(pageWindow(0, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(1, 0)).toEqual([1]);
  });
});
