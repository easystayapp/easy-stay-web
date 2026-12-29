import { describe, expect, it } from "vitest";
import { RENT_MAX, rentFilter, sliderMax } from "./rent-range";

describe("the rent filter", () => {
  it("keeps a typed maximum at or above the slider's top", () => {
    expect(rentFilter(null, 50_000)).toEqual({ minRent: null, maxRent: 50_000 });
    expect(rentFilter(10_000, 80_000)).toEqual({ minRent: 10_000, maxRent: 80_000 });
  });

  it("has no minimum at 0 and no maximum when none is given", () => {
    expect(rentFilter(0, null)).toEqual({ minRent: null, maxRent: null });
    expect(rentFilter(null, 12_000)).toEqual({ minRent: null, maxRent: 12_000 });
  });

  it("swaps a reversed pair", () => {
    expect(rentFilter(20_000, 8_000)).toEqual({ minRent: 8_000, maxRent: 20_000 });
  });
});

describe("the slider's maximum", () => {
  it("is the thumb's value below the top", () => {
    expect(sliderMax(18_000, null)).toBe(18_000);
    expect(sliderMax(18_000, 80_000)).toBe(18_000); // dragged down from a typed maximum
  });

  it("means no limit at the top of the track", () => {
    expect(sliderMax(RENT_MAX, null)).toBeNull();
    expect(sliderMax(RENT_MAX, 30_000)).toBeNull();
  });

  it("keeps a typed maximum the track can't show while the thumb stays at the top", () => {
    expect(sliderMax(RENT_MAX, 80_000)).toBe(80_000);
    expect(sliderMax(RENT_MAX, RENT_MAX)).toBe(RENT_MAX);
  });
});
