import { describe, expect, test } from "vitest";
import { MAX_MENU_TIME } from "./extras";
import { CLOCK_HOURS, CLOCK_MINUTES, MAX_GATE_NOTE, NO_TIME, formatGate, formatRange, joinTime, minuteOptions, parseDisplay, parseGate, parseRange, splitTime, toDisplay } from "./time-text";

describe("a picked time as text", () => {
  test("a picker's value reads as a 12-hour time", () => {
    expect(toDisplay("08:00")).toBe("8:00 AM");
    expect(toDisplay("00:05")).toBe("12:05 AM");
    expect(toDisplay("12:00")).toBe("12:00 PM");
    expect(toDisplay("22:30")).toBe("10:30 PM");
    expect(toDisplay("")).toBe("");
    expect(toDisplay("8:00 AM")).toBe("");
  });

  test("the text reads back as the picker's value, however it was typed", () => {
    expect(parseDisplay("8:00 AM")).toBe("08:00");
    expect(parseDisplay("10:30 PM")).toBe("22:30");
    expect(parseDisplay("8.30 pm")).toBe("20:30");
    expect(parseDisplay(" 8 PM ")).toBe("20:00");
    expect(parseDisplay("10:30pm")).toBe("22:30");
    expect(parseDisplay("12 a.m.")).toBe("00:00");
    expect(parseDisplay("12:15 pm")).toBe("12:15");
    expect(parseDisplay("20:30")).toBe("20:30");
  });

  test("text that isn't one clear time is not guessed", () => {
    for (const text of ["", "8:30", "8", "after dinner", "13 pm", "8:75 am", "25:00", "Gate closes 10:30 pm", "8 am sharp"]) expect(parseDisplay(text)).toBeNull();
  });

  test("every minute of the day survives the round trip", () => {
    for (let m = 0; m < 24 * 60; m += 7) {
      const value = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      expect(parseDisplay(toDisplay(value))).toBe(value);
    }
  });
});

describe("a meal's time", () => {
  test("a single time or a range, within the menu's 20 characters", () => {
    expect(formatRange("08:00", null)).toBe("8:00 AM");
    expect(formatRange("08:00", "09:30")).toBe("8:00 AM – 9:30 AM");
    expect(formatRange("10:30", "12:30").length).toBeLessThanOrEqual(MAX_MENU_TIME);
    expect(formatRange("", "09:30")).toBe("");
  });

  test("what the pickers wrote reads back", () => {
    expect(parseRange("8:00 AM")).toEqual({ from: "08:00", to: null });
    expect(parseRange("8:00 AM – 9:30 AM")).toEqual({ from: "08:00", to: "09:30" });
    expect(parseRange(formatRange("19:30", "21:00"))).toEqual({ from: "19:30", to: "21:00" });
  });

  test("ranges people typed before there were pickers are understood", () => {
    expect(parseRange("8–9:30 am")).toEqual({ from: "08:00", to: "09:30" });
    expect(parseRange("7:30-9:30 PM")).toEqual({ from: "19:30", to: "21:30" });
    expect(parseRange("8 am to 9 am")).toEqual({ from: "08:00", to: "09:00" });
    expect(parseRange("8 am - 9.30")).toEqual({ from: "08:00", to: "09:30" });
    // AM or PM said once counts for both ends, unless the range would then run backwards.
    expect(parseRange("11–1 pm")).toEqual({ from: "11:00", to: "13:00" });
    expect(parseRange("11 am - 1")).toEqual({ from: "11:00", to: "13:00" });
    expect(parseRange("12-1 pm")).toEqual({ from: "12:00", to: "13:00" });
    expect(parseRange("8.30 pm")).toEqual({ from: "20:30", to: null });
  });

  test("anything else is left alone", () => {
    for (const text of ["", "7:30-9", "morning", "8 am - 9 am - 10 am", "after 8 pm", "8ish"]) expect(parseRange(text)).toBeNull();
  });
});

describe("the gate's closing time", () => {
  test("a time, with a note after it when there is one", () => {
    expect(formatGate("22:30", "")).toBe("10:30 PM");
    expect(formatGate("22:30", "  ")).toBe("10:30 PM");
    expect(formatGate("22:30", "ring the warden after")).toBe("10:30 PM · ring the warden after");
    expect(formatGate("22:30", "x".repeat(MAX_GATE_NOTE)).length).toBeLessThanOrEqual(60);
  });

  test("it reads back, the note as typed", () => {
    expect(parseGate("10:30 PM")).toEqual({ time: "22:30", note: "" });
    expect(parseGate("10:30 pm · ring the warden after ")).toEqual({ time: "22:30", note: "ring the warden after " });
    expect(parseGate("11 PM · back gate · ask the guard")).toEqual({ time: "23:00", note: "back gate · ask the guard" });
  });

  test("a sentence typed earlier isn't taken for a time", () => {
    expect(parseGate("Gate closes 10:30 pm")).toBeNull();
    expect(parseGate("Gate closes 11 PM, ring the warden after")).toBeNull();
    expect(parseGate("")).toBeNull();
  });
});

describe("the 12-hour picker", () => {
  test("a picker's value splits into hour, minutes and AM or PM", () => {
    expect(splitTime("08:05")).toEqual({ hour: "8", minute: "05", period: "AM" });
    expect(splitTime("00:30")).toEqual({ hour: "12", minute: "30", period: "AM" });
    expect(splitTime("12:00")).toEqual({ hour: "12", minute: "00", period: "PM" });
    expect(splitTime("22:45")).toEqual({ hour: "10", minute: "45", period: "PM" });
    expect(splitTime("")).toEqual(NO_TIME);
    expect(splitTime("8:00 AM")).toEqual(NO_TIME);
  });

  test("the parts join back only once all three are picked", () => {
    expect(joinTime({ hour: "8", minute: "05", period: "AM" })).toBe("08:05");
    expect(joinTime({ hour: "12", minute: "00", period: "AM" })).toBe("00:00");
    expect(joinTime({ hour: "12", minute: "15", period: "PM" })).toBe("12:15");
    expect(joinTime({ hour: "7", minute: "30", period: "PM" })).toBe("19:30");
    expect(joinTime({ hour: "8", minute: "00", period: "" })).toBe("");
    expect(joinTime({ hour: "", minute: "00", period: "PM" })).toBe("");
    expect(joinTime({ hour: "8", minute: "", period: "PM" })).toBe("");
    expect(joinTime({ hour: "13", minute: "00", period: "PM" })).toBe("");
  });

  test("every minute of the day survives the round trip", () => {
    for (let m = 0; m < 24 * 60; m++) {
      const value = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      expect(joinTime(splitTime(value))).toBe(value);
    }
  });

  test("minutes come every 5, keeping a saved minute that isn't on one", () => {
    expect(CLOCK_HOURS).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
    expect(minuteOptions("")).toEqual(CLOCK_MINUTES);
    expect(minuteOptions("30")).toEqual(CLOCK_MINUTES);
    expect(minuteOptions("07")).toEqual(["00", "05", "07", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"]);
  });
});
