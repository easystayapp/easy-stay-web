import { describe, expect, it } from "vitest";
import { CITY_COOKIE, cityCookie, cityFromCookie } from "./prefs";

describe("the chosen city's cookie", () => {
  it("is kept a year, for the whole site, and sent on top-level navigations", () => {
    expect(cityCookie("Hyderabad")).toBe("easystay_city=Hyderabad; Max-Age=31536000; Path=/; SameSite=Lax");
  });

  it("survives a city name with spaces and punctuation", () => {
    const line = cityCookie("Navi Mumbai; x=1");
    expect(line.split(";")[0]).toBe("easystay_city=Navi%20Mumbai%3B%20x%3D1");
    expect(cityFromCookie(line.split(";")[0])).toBe("Navi Mumbai; x=1");
  });

  it("is found among other cookies", () => {
    expect(cityFromCookie(`a=1; ${CITY_COOKIE}=Pune; b=2`)).toBe("Pune");
  });

  it("is null when absent, empty or broken", () => {
    expect(cityFromCookie(null)).toBeNull();
    expect(cityFromCookie("a=1; other_city=Pune")).toBeNull();
    expect(cityFromCookie(`${CITY_COOKIE}=`)).toBeNull();
    expect(cityFromCookie(`${CITY_COOKIE}=%E0%A4%A`)).toBeNull();
  });
});
