/**
 * EasyStay's own banners and posters: one for each QR code, naming no property, so they can be
 * printed before the team knows where each will go up. The code is assigned at the gate.
 */
import { type Measure, bannerSvg, posterSvg } from "@/components/manage/poster-art";

export const BLANK_HEADLINES = ["Rooms available", "Beds available", "PG available", "Flats for rent"];

export type BlankShape = "wide" | "a4";

/** What stands where the property's name would: true of any place on EasyStay. */
const LINE = "See photos, rent & book a visit";

export function blankBanner(shape: BlankShape, { code, url }: { code: string; url: string }, headline: string, m: Measure, fontFamily: string, fontCss = ""): string {
  const said = { headline: headline.trim() || BLANK_HEADLINES[0], title: LINE, place: "", chips: [], url, phone: "", code };
  return shape === "wide"
    ? bannerSvg(said, m, fontFamily, fontCss)
    : posterSvg({ ...said, website: "", rent: null, rentFrom: false, tabs: false, inkSaver: false, toLet: true }, m, fontFamily, fontCss);
}
