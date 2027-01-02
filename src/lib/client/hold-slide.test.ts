import { describe, expect, it } from "vitest";
import { boxUnderFinger, nearestBox } from "./hold-slide";

const row = [0, 60, 120].map((x) => ({ x, y: 4, w: 56, h: 40 }));

describe("hold and slide", () => {
  it("finds the item under the finger, or the nearest one in a gap or past the ends", () => {
    expect(nearestBox(row, 70, 20)).toBe(1);
    expect(nearestBox(row, 59, 20)).toBe(1);
    expect(nearestBox(row, 400, 90)).toBe(2);
    expect(nearestBox([], 0, 0)).toBe(-1);
  });
  it("centres the highlight under the finger and keeps it within the row", () => {
    expect(boxUnderFinger(row, row[1], 90, 200)).toEqual({ x: 62, y: 4, w: 56, h: 40 });
    expect(boxUnderFinger(row, row[0], -50, 0).x).toBe(0);
    expect(boxUnderFinger(row, row[2], 999, 0).x).toBe(120);
  });
});
