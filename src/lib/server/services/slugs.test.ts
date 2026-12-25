import { describe, expect, it } from "vitest";
import { slugBase } from "@/lib/domain/slug";
import { emptySummary } from "@/lib/domain/rating";
import type { Property } from "@/lib/domain/types";
import { getRepositories } from "../repositories";
import { ensureSlug, resolveListing } from "./slugs";

async function listing(title: string, status: Property["status"] = "active") {
  const repos = await getRepositories();
  const now = new Date();
  const p = await repos.properties.create({
    ownerId: "owner-1",
    type: "pg",
    sharing: "2_sharing",
    title,
    rent: 6000,
    deposit: null,
    location: { city: "Hyderabad", locality: "Kukatpally (KPHB Phase 1)", address: "", geo: null },
    photos: [],
    availableFor: "anyone",
    contact: { phone: "+919876543210", whatsapp: null, method: "both" },
    furnishing: null,
    food: false,
    amenities: [],
    electricity: null,
    availableFrom: null,
    description: "",
    status,
    publishedAt: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
    availabilityConfirmedAt: null,
    viewCount: 0,
    ratingSummary: emptySummary(),
    unitId: null,
    availableBeds: null,
    adminBlocked: false,
    adminBlockReason: null,
    featuredUntil: null,
    createdAt: now,
    updatedAt: now,
  });
  return { repos, p };
}

describe("slugBase", () => {
  it("names a listing by its title, area and city, without repeating what the title says", () => {
    expect(slugBase({ title: "Girls Hostel, 3 Sharing", locality: "Kukatpally (KPHB)", city: "Hyderabad" })).toBe("girls-hostel-3-sharing-kukatpally-hyderabad");
    expect(slugBase({ title: "Sunrise PG Kukatpally · Room 2", locality: "Kukatpally", city: "Hyderabad" })).toBe("sunrise-pg-kukatpally-room-2-hyderabad");
    expect(slugBase({ title: "", locality: "", city: "" })).toBe("easystay-listing");
    expect(slugBase({ title: "Lakeview", locality: "", city: "" })).toBe("stay-lakeview");
    expect(slugBase({ title: "word ".repeat(40), locality: "Area", city: "City" }).length).toBeLessThanOrEqual(70);
  });
});

describe("listing link names", () => {
  it("gives a listing one name, keeps it when the title changes, and opens it by name or id", async () => {
    const { repos, p } = await listing("Sunrise PG");
    const slug = await ensureSlug(repos, p);
    expect(slug).toBe("sunrise-pg-kukatpally-hyderabad");
    expect((await repos.properties.get(p.id))?.slug).toBe(slug);

    await repos.properties.update(p.id, { title: "Moonlight PG" });
    expect(await ensureSlug(repos, (await repos.properties.get(p.id))!)).toBe(slug);
    expect(await resolveListing(repos, slug!)).toEqual({ id: p.id, slug });
    expect(await resolveListing(repos, p.id)).toEqual({ id: p.id, slug });
  });

  it("numbers a second listing with the same name", async () => {
    const a = await listing("Sunrise PG");
    const b = await listing("Sunrise PG");
    expect(await ensureSlug(a.repos, a.p)).toBe("sunrise-pg-kukatpally-hyderabad");
    expect(await ensureSlug(b.repos, b.p)).toBe("sunrise-pg-kukatpally-hyderabad-2");
    expect(await resolveListing(b.repos, "sunrise-pg-kukatpally-hyderabad-2")).toEqual({ id: b.p.id, slug: "sunrise-pg-kukatpally-hyderabad-2" });
  });

  it("finds the name again when the copy on the listing is lost, and ignores a copied name", async () => {
    const a = await listing("Sunrise PG");
    const b = await listing("Lakeview PG");
    const slug = await ensureSlug(a.repos, a.p);
    // As after the app rewrote the listing: no copy on it.
    expect(await ensureSlug(a.repos, { ...a.p, slug: null })).toBe(slug);
    // An owner writes another listing's name on their own: its id link still opens their own listing.
    await b.repos.properties.setSlug(b.p.id, slug!);
    expect(await resolveListing(b.repos, b.p.id)).toEqual({ id: b.p.id, slug: "lakeview-pg-kukatpally-hyderabad" });
    expect(await resolveListing(a.repos, slug!)).toEqual({ id: a.p.id, slug });
  });

  it("leaves drafts and unknown links alone", async () => {
    const { repos, p } = await listing("Half done", "draft");
    expect(await ensureSlug(repos, p)).toBeNull();
    expect(await resolveListing(repos, "no-such-place")).toBeNull();
    expect(await resolveListing(repos, "nosuchid")).toBeNull();
  });
});
