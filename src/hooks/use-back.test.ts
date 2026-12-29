import { describe, expect, it } from "vitest";
import { siteHistory } from "./use-back";

const ORIGIN = "https://easystay.in";
const base = { origin: ORIGIN, navigationIndex: null, historyLength: 2, movedInApp: false, referrer: "" };

describe("whether Back stays on the site", () => {
  it("follows the browser's own list of this site's entries where there is one", () => {
    expect(siteHistory({ ...base, navigationIndex: 0, movedInApp: true, referrer: `${ORIGIN}/` })).toBe(false);
    expect(siteHistory({ ...base, navigationIndex: 2 })).toBe(true);
  });

  it("is no on a first page opened from a QR scan, a shared link or a search engine", () => {
    expect(siteHistory({ ...base, historyLength: 1 })).toBe(false);
    expect(siteHistory({ ...base, referrer: "https://www.google.com/" })).toBe(false);
    expect(siteHistory({ ...base, referrer: "" })).toBe(false);
  });

  it("is yes once the visitor has moved between pages here", () => {
    expect(siteHistory({ ...base, movedInApp: true })).toBe(true);
  });

  it("is yes when the page before was this site's (a full page load from one of its links)", () => {
    expect(siteHistory({ ...base, referrer: `${ORIGIN}/properties?city=Hyderabad` })).toBe(true);
  });

  it("is no for a look-alike origin or a broken referrer", () => {
    expect(siteHistory({ ...base, referrer: "https://easystay.in.evil.example/" })).toBe(false);
    expect(siteHistory({ ...base, referrer: "not a url" })).toBe(false);
  });

  it("is no with a single history entry, whatever else is known", () => {
    expect(siteHistory({ ...base, historyLength: 1, movedInApp: true, referrer: `${ORIGIN}/` })).toBe(false);
  });
});
