import { describe, expect, it } from "vitest";
import { appendDictation, dictationProblem, readResults, tidySpeech, type SpokenResult } from "./dictation";

const result = (transcript: string, isFinal: boolean): SpokenResult => ({ isFinal, length: 1, 0: { transcript } });

describe("tidySpeech", () => {
  it("squeezes whitespace and trims", () => {
    expect(tidySpeech("  the tap \n is   leaking ")).toBe("the tap is leaking");
  });
});

describe("appendDictation", () => {
  it("fills an empty field, starting with a capital", () => {
    expect(appendDictation("", "the tap is leaking")).toBe("The tap is leaking");
  });

  it("adds a space after existing text", () => {
    expect(appendDictation("The tap", "is leaking")).toBe("The tap is leaking");
  });

  it("adds no second space after a space or a new line", () => {
    expect(appendDictation("The tap ", "is leaking")).toBe("The tap is leaking");
    expect(appendDictation("Hello\n", "water is off")).toBe("Hello\nWater is off");
  });

  it("capitalises after the end of a sentence", () => {
    expect(appendDictation("It broke.", "please fix it")).toBe("It broke. Please fix it");
    expect(appendDictation("Why?  ", "no idea")).toBe("Why?  No idea");
  });

  it("keeps the text as is when nothing was heard", () => {
    expect(appendDictation("Hi", "   ")).toBe("Hi");
  });

  it("cuts to maxLength", () => {
    expect(appendDictation("12345", "abcdef", 8)).toBe("12345 ab");
    expect(appendDictation("12345", "abc", 5)).toBe("12345");
    expect(appendDictation("", "hello", 0)).toBe("");
  });
});

describe("readResults", () => {
  it("joins everything heard from an index, and counts settled results", () => {
    const rs = [result("the tap", true), result(" is leaking", true), result("since mon", false)];
    expect(readResults(rs)).toEqual({ text: "the tap is leaking since mon", settled: 2 });
    expect(readResults(rs, 2)).toEqual({ text: "since mon", settled: 2 });
  });

  it("does not count a final result after an interim one as settled", () => {
    expect(readResults([result("a", false), result("b", true)]).settled).toBe(0);
  });

  it("skips results without alternatives", () => {
    expect(readResults([{ isFinal: true, length: 0 }, result("ok", true)])).toEqual({ text: "ok", settled: 2 });
  });
});

describe("dictationProblem", () => {
  it("explains a blocked microphone", () => {
    expect(dictationProblem("not-allowed")).toBe("Allow microphone access to dictate.");
  });

  it("stays quiet on silence and cancels", () => {
    expect(dictationProblem("no-speech")).toBeNull();
    expect(dictationProblem("aborted")).toBeNull();
  });
});
