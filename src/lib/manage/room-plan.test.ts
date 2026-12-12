import { describe, expect, test } from "vitest";
import { nextRoomNumber, roomsMissing } from "./room-plan";

describe("rooms from the floor plan", () => {
  test("the count starts at what the floor still misses, and never below one", () => {
    expect(roomsMissing(6, 2)).toBe(4);
    expect(roomsMissing(6, 6)).toBe(1);
    expect(roomsMissing(6, 9)).toBe(1);
    expect(roomsMissing(undefined, 3)).toBe(1);
  });

  test("an empty floor starts at floor × 100 + 1", () => {
    expect(nextRoomNumber(0, [], [])).toBe("001");
    expect(nextRoomNumber(1, [], [])).toBe("101");
    expect(nextRoomNumber(12, [], [])).toBe("1201");
    // 201 is used on another floor of the property.
    expect(nextRoomNumber(2, [], ["101", "201", "202"])).toBe("203");
  });

  test("a floor with rooms continues its own numbering", () => {
    expect(nextRoomNumber(1, ["101", "103", "102"], ["101", "102", "103"])).toBe("104");
    expect(nextRoomNumber(0, ["G1", "G2"], ["G1", "G2"])).toBe("G3");
    expect(nextRoomNumber(1, ["A-09"], ["A-09"])).toBe("A-10");
    expect(nextRoomNumber(1, ["11", "12"], ["11", "12", "13"])).toBe("14");
    expect(nextRoomNumber(1, ["g1"], ["g1", "G2"])).toBe("g3");
    // Four rooms from 101 would collide with 103 elsewhere: the run starts after it.
    expect(nextRoomNumber(1, [], ["103"], 4)).toBe("104");
    expect(nextRoomNumber(1, [], ["103"], 2)).toBe("101");
  });

  test("rooms with names instead of numbers get no suggestion", () => {
    expect(nextRoomNumber(1, ["Villa", "Annexe"], ["Villa", "Annexe"])).toBe("");
  });
});
