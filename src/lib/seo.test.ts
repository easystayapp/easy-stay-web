import { describe, expect, it } from "vitest";
import { cityOfListingPath, pageOpenGraph, SITE_NAME } from "./seo";

const cities = [
  { id: "hyderabad", label: "Hyderabad" },
  { id: "mumbai", label: "Mumbai" },
  { id: "navi-mumbai", label: "Navi Mumbai" },
];

describe("the city a listing link names", () => {
  it("is read from the end of the link name", () => {
    expect(cityOfListingPath("/properties/sunrise-pg-kukatpally-hyderabad", cities)?.id).toBe("hyderabad");
  });
  it("ignores the number added to a repeated name", () => {
    expect(cityOfListingPath("/properties/sunrise-pg-kukatpally-hyderabad-2", cities)?.id).toBe("hyderabad");
  });
  it("prefers the longer city name", () => {
    expect(cityOfListingPath("/properties/green-homes-vashi-navi-mumbai", cities)?.id).toBe("navi-mumbai");
  });
  it("is found when the title already names the city, so it isn't last", () => {
    expect(cityOfListingPath("/properties/hyderabad-boys-hostel-ameerpet", cities)?.id).toBe("hyderabad");
  });
  it("covers the pages under a listing", () => {
    expect(cityOfListingPath("/properties/sunrise-pg-kukatpally-hyderabad/rate", cities)?.id).toBe("hyderabad");
  });
  it("is nothing for an id link, a word that only contains a city, or another page", () => {
    expect(cityOfListingPath("/properties/Ab3xK9pQ2LmN7", cities)).toBeNull();
    expect(cityOfListingPath("/properties/secunderabadhyderabadi-pg-x", cities)).toBeNull();
    expect(cityOfListingPath("/pg/hyderabad", cities)).toBeNull();
    expect(cityOfListingPath("/properties", cities)).toBeNull();
    expect(cityOfListingPath(null, cities)).toBeNull();
  });
});

describe("a page's openGraph", () => {
  it("keeps the site name and locale the root layout sets", () => {
    expect(pageOpenGraph({ title: "A place" })).toEqual({ siteName: SITE_NAME, locale: "en_IN", title: "A place" });
  });
  it("lets the page override them", () => {
    expect(pageOpenGraph({ locale: "hi_IN" }).locale).toBe("hi_IN");
  });
});
