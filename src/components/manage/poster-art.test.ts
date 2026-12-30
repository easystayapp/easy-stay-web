import { describe, expect, it } from "vitest";
import { type PosterListing, type PosterSpec, posterChips, bannerSvg, posterHeadlines, posterSvg } from "./poster-art";
import { blankBanner } from "@/components/admin/qr/blank-banner";
import { imagePdf, imagesPdf } from "./poster-export";

/** A rough stand-in for the font: every character 0.55 em wide. */
const measure = (text: string, _weight: number, size: number) => text.length * size * 0.55;

const pg: PosterListing = {
  title: "Sri Lakshmi Ladies PG",
  type: "pg",
  sharing: "2_sharing",
  rent: 8500,
  locality: "Koramangala",
  city: "Bengaluru",
  availableFor: "female",
  furnishing: "furnished",
  food: true,
  amenities: ["wifi", "ac"],
};

const spec = (over: Partial<PosterSpec> = {}): PosterSpec => ({
  headline: "PG for women",
  title: pg.title,
  place: "Koramangala, Bengaluru",
  rent: 8500,
  rentFrom: true,
  chips: posterChips(pg),
  url: "https://easystay.in/qr/abcdefghjk",
  website: "https://easystay.in/properties/abc123",
  phone: "",
  tabs: false,
  inkSaver: false,
  ...over,
});

describe("poster content", () => {
  it("suggests headlines that suit the listing", () => {
    expect(posterHeadlines(pg)[0]).toBe("PG for women");
    expect(posterHeadlines({ type: "flat", sharing: "2bhk", availableFor: "anyone" })[0]).toBe("2 BHK for rent");
    expect(posterHeadlines({ type: "room", sharing: "1rk", availableFor: "male" })[0]).toBe("Room for rent");
  });

  it("lists what the listing offers", () => {
    expect(posterChips(pg).map((c) => c.label)).toEqual(["2 sharing", "Women only", "Food included", "Wi-Fi", "AC", "Furnished"]);
  });
});

describe("posterSvg", () => {
  it("is one A4 SVG with the rent and the listing's text", () => {
    const svg = posterSvg(spec(), measure, "Arial");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('viewBox="0 0 210 297"');
    expect(svg).toContain("₹8,500");
    expect(svg).toContain("Sri Lakshmi Ladies PG");
    // The website link is what is printed to read; the QR link is only inside the code.
    expect(svg).toContain("easystay.in/properties/");
    expect(svg).not.toContain("easystay.in/qr/");
  });

  it("escapes what the owner typed", () => {
    const svg = posterSvg(spec({ headline: "<script>x</script>", phone: '"98" & <b>' }), measure, "Arial");
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("prints no phone or rent unless asked to", () => {
    const svg = posterSvg(spec({ rent: null }), measure, "Arial");
    expect(svg).not.toContain("₹");
    expect(svg).not.toContain("M13.832 16.568"); // the phone icon
    expect(posterSvg(spec({ phone: "98765 43210" }), measure, "Arial")).toContain("98765 43210");
  });

  it("prints no link when it has none to print", () => {
    expect(posterSvg(spec({ website: "" }), measure, "Arial")).not.toContain("easystay.in/");
  });

  it("leaves no empty band: the QR block starts soon after what is above it, whatever the listing says", () => {
    for (const over of [{ rent: null, chips: [] }, { rent: null }, { headline: "To Let", rent: null }, { title: "Sri Venkateswara Luxury Executive Ladies Hostel and PG" }, { tabs: true }]) {
      const svg = posterSvg(spec(over), measure, "Arial");
      const block = /<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" rx="5" fill="#ffffff" stroke="#[0-9a-f]+" stroke-width="0.6"/i.exec(svg)!;
      const above = svg.slice(0, block.index);
      const ends = [...above.matchAll(/<text x="[\d.]+" y="([\d.]+)"/g)].map((t) => Number(t[1]));
      const gap = Number(block[1]) - Math.max(...ends);
      expect(gap).toBeGreaterThan(5);
      expect(gap).toBeLessThan(32);
      expect(Number(block[1]) + Number(block[2])).toBeLessThanOrEqual(297 - 10);
    }
  });

  it("adds seven tear-off slips when asked", () => {
    const count = (s: string) => (s.match(/shape-rendering="crispEdges"/g) ?? []).length;
    expect(count(posterSvg(spec(), measure, "Arial"))).toBe(1);
    expect(count(posterSvg(spec({ tabs: true }), measure, "Arial"))).toBe(8);
  });
});

describe("To Let by the QR code", () => {
  const letY = (svg: string) => Number(/ y="([\d.]+)"[^>]*>To Let</.exec(svg)?.[1]);
  const qrY = (svg: string) => Number(/translate\([\d.]+ ([\d.]+)\) scale\([\d.]+\)" d="[^"]*" fill="#1e1b1f" shape-rendering/.exec(svg)![1]);

  it("is above the code on every banner, whatever the headline", () => {
    for (const headline of ["Rooms available", "PG for men", ""]) {
      const svg = bannerSvg({ headline, title: pg.title, place: "", chips: [], url: "https://easystay.in/qr/abcdefghjk", phone: "" }, measure, "Arial");
      expect(letY(svg)).toBeLessThan(qrY(svg));
    }
  });

  it("is over the words beside the code on a poster that asks for it, and the block still fits the page", () => {
    expect(posterSvg(spec(), measure, "Arial")).not.toContain(">To Let<");
    const long = "Sri Venkateswara Luxury Executive Ladies Hostel and PG";
    for (const over of [{}, { rent: null }, { website: "", phone: "98765 43210" }, { title: long, headline: long.slice(0, 32), phone: "98765 43210" }, { tabs: true }]) {
      const svg = posterSvg(spec({ toLet: true, ...over }), measure, "Arial");
      const scanY = Number(/ y="([\d.]+)"[^>]*>Scan/.exec(svg)![1]);
      expect(letY(svg)).toBeGreaterThan(qrY(svg));
      expect(letY(svg)).toBeLessThan(scanY);
      const block = /y="([\d.]+)" width="[\d.]+" height="([\d.]+)" rx="5" fill="#ffffff" stroke="#1e1b1f"/.exec(svg)!;
      expect(Number(block[1]) + Number(block[2])).toBeLessThanOrEqual(297 - 10);
      // The words beside the code end inside the box.
      expect(Number(/ y="([\d.]+)"[^>]*>[^<]*No brokerage\.</.exec(svg)![1])).toBeLessThan(Number(block[1]) + Number(block[2]) - 4);
    }
  });
});

describe("bannerSvg", () => {
  const banner = (over = {}) => bannerSvg({ headline: "Rooms available", title: pg.title, place: "Koramangala, Bengaluru", chips: posterChips(pg), url: "https://easystay.in/qr/abcdefghjk", phone: "", ...over }, measure, "Arial");

  it("is a 2:1 SVG with one QR code, its link to type, and the property's text", () => {
    const svg = banner();
    expect(svg).toContain('viewBox="0 0 600 300"');
    expect(svg.match(/shape-rendering="crispEdges"/g)).toHaveLength(1);
    expect(svg).not.toContain("easystay.in/qr/");
    for (const s of ["Rooms available", pg.title, "Koramangala, Bengaluru", "Women only"]) expect(svg).toContain(s);
  });

  it("prints a phone number only when given, and escapes what was typed", () => {
    expect(banner()).not.toContain("M13.832 16.568");
    const svg = banner({ phone: "98765 <b>", headline: "<script>" });
    // The number leaves room for what the property offers.
    expect(banner({ phone: "98765 43210" })).toContain("Women only");
    expect(svg).toContain("98765 &lt;b&gt;");
    expect(svg).not.toContain("<script>");
  });
});

it("puts no text into the SVG unescaped, from any field", () => {
  const bad = `"'><img src=x onerror=alert(1)><script>`;
  const said = { headline: bad, title: bad, place: bad, phone: bad, url: `https://x.y/${bad}`, chips: [{ icon: "bed" as const, label: bad }] };
  for (const svg of [bannerSvg(said, () => 1, "Arial"), posterSvg({ ...spec(), ...said, website: bad, tabs: true }, () => 1, "Arial")]) {
    expect(svg).toContain("&lt;img");
    expect(svg).not.toMatch(/<(img|script)/);
    expect(svg).not.toContain(`"'>`);
  }
});

describe("blankBanner", () => {
  it("prints its own code, To Let and the headline, on either shape", () => {
    for (const shape of ["wide", "a4"] as const) {
      const svg = blankBanner(shape, { code: "8pgasrzyqe", url: "https://easystay.in/qr/8pgasrzyqe" }, "<b>PG</b>", measure, "Arial");
      for (const s of [">8pgasrzyqe<", ">To Let<", "&lt;b&gt;PG"]) expect(svg).toContain(s);
      expect(blankBanner(shape, { code: "a", url: "x" }, "  ", measure, "Arial")).toContain("Rooms");
    }
  });
});

describe("imagePdf", () => {
  it("gives each image a page of its own", async () => {
    const one = { jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), wPx: 10, hPx: 5 };
    const text = new TextDecoder("latin1").decode(await imagesPdf([one, one, one], 200, 100).arrayBuffer());
    expect(text).toContain("/Kids [3 0 R 6 0 R 9 0 R] /Count 3");
    expect(text.match(/\/Type \/Page /g)).toHaveLength(3);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(11);
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });

  it("writes a cross-reference table that points at each object", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const bytes = new Uint8Array(await imagePdf(jpeg, 10, 14, 595.28, 841.89).arrayBuffer());
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((o, i) => expect(text.slice(o, o + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`));
  });
});
