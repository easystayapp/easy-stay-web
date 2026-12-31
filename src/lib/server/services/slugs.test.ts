import { describe, expect, it } from "vitest";
import { listingPath, slugBase } from "@/lib/domain/slug";
import { emptySummary } from "@/lib/domain/rating";
import type { Property } from "@/lib/domain/types";
import { getRepositories } from "../repositories";
import { makeAuth, makeUser } from "@/test/factories";
import { memoryStore } from "../repositories/memory";
import { propertyLinks } from "./property-links";
import { emptyFilters } from "@/lib/domain/search";
import { getPropertyStats, searchProperties } from "./properties";
import { buildingSlugs, ensureSlug, resolveListing } from "./slugs";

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
    expect(await resolveListing(repos, slug!)).toEqual({ id: p.id, slug, whole: null, option: null });
    expect(await resolveListing(repos, p.id)).toEqual({ id: p.id, slug, whole: null, option: null });
  });

  it("numbers a second listing with the same name", async () => {
    const a = await listing("Sunrise PG");
    const b = await listing("Sunrise PG");
    expect(await ensureSlug(a.repos, a.p)).toBe("sunrise-pg-kukatpally-hyderabad");
    expect(await ensureSlug(b.repos, b.p)).toBe("sunrise-pg-kukatpally-hyderabad-2");
    expect(await resolveListing(b.repos, "sunrise-pg-kukatpally-hyderabad-2")).toEqual({ id: b.p.id, slug: "sunrise-pg-kukatpally-hyderabad-2", whole: null, option: null });
  });

  it("finds the name again when the copy on the listing is lost, and ignores a copied name", async () => {
    const a = await listing("Sunrise PG");
    const b = await listing("Lakeview PG");
    const slug = await ensureSlug(a.repos, a.p);
    // As after the app rewrote the listing: no copy on it.
    expect(await ensureSlug(a.repos, { ...a.p, slug: null })).toBe(slug);
    // An owner writes another listing's name on their own: its id link still opens their own listing.
    await b.repos.properties.setSlug(b.p.id, slug!);
    expect(await resolveListing(b.repos, b.p.id)).toEqual({ id: b.p.id, slug: "lakeview-pg-kukatpally-hyderabad", whole: null, option: null });
    expect(await resolveListing(a.repos, slug!)).toEqual({ id: a.p.id, slug, whole: null, option: null });
  });

  it("leaves drafts and unknown links alone", async () => {
    const { repos, p } = await listing("Half done", "draft");
    expect(await ensureSlug(repos, p)).toBeNull();
    expect(await resolveListing(repos, "no-such-place")).toBeNull();
    expect(await resolveListing(repos, "nosuchid")).toBeNull();
  });
});

describe("a property's link name", () => {
  const building = (id: string, ownerId = "owner-1", name = "Shanti Residency PG") => ({
    id, ownerId, kind: "PG", name, city: "Bangalore", state: "Karnataka", locality: "Koramangala", members: { c1: "caretaker" },
  });
  async function property(id: string, name?: string) {
    const { repos, p } = await listing(`${name ?? "Shanti Residency PG"} · Room 103`);
    await repos.docs("buildings").set(id, building(id, "owner-1", name));
    await repos.docs("units").set(`${id}-103`, { ownerId: "owner-1", buildingId: id, type: "PG_HOSTEL", number: "103", listingId: p.id });
    await repos.properties.linkUnit(p.id, `${id}-103`, 1);
    return { repos, p };
  }

  it("is its name and place, without the room, for its owner and caretakers, and stays when it is renamed", async () => {
    const { repos, p } = await property("b1");
    const slug = (await propertyLinks(repos, makeAuth("owner-1"))).slugs.b1;
    expect(slug).toMatch(/^shanti-residency-pg-koramangala-(bengaluru|bangalore)$/);
    expect(await propertyLinks(repos, makeAuth("c1"))).toMatchObject({ slugs: { b1: slug } });
    expect((await propertyLinks(repos, makeAuth("x1"))).slugs).toEqual({});
    expect(await resolveListing(repos, slug)).toMatchObject({ id: p.id, slug, option: null });
    memoryStore().users.set("owner-1", makeUser("owner-1", true));
    expect((await getPropertyStats(repos, makeAuth("owner-1"), p.id)).property).toEqual({ name: "Shanti Residency PG", slug });

    // The room's id, and the name rooms used to be given, lead to the property's name.
    await repos.docs("listingSlugs").set("shanti-residency-pg-room-103-koramangala-bengaluru", { propertyId: p.id, createdAt: 1 });
    for (const link of [p.id, "shanti-residency-pg-room-103-koramangala-bengaluru"]) expect(await resolveListing(repos, link)).toMatchObject({ id: p.id, slug, option: null });
    // A listing that isn't one of its rooms can't be opened under its name.
    const { p: solo } = await listing("Solo PG");
    expect(await resolveListing(repos, slug, solo.id)).toMatchObject({ id: p.id, option: null });

    await repos.docs("buildings").merge("b1", { name: "New Name PG" });
    expect((await propertyLinks(repos, makeAuth("owner-1"))).slugs.b1).toBe(slug);
  });

  it("is where a room's card leads, so opening it isn't a redirect", async () => {
    const { repos, p } = await property("b9", "Card PG");
    const card = (await searchProperties(repos, { ...emptyFilters("Hyderabad"), q: "Card PG" })).items[0];
    const link = new URL(listingPath(card), "https://easystay.test");
    const name = link.pathname.replace("/properties/", "");
    // The page moves a visitor on only when the name in the address isn't the one it is shown under.
    expect(await resolveListing(repos, name, link.searchParams.get("option"))).toMatchObject({ id: p.id, slug: name });
    expect(listingPath({ id: "x", slug: null })).toBe("/properties/x");
  });

  it("numbers a second property of the same name, and never opens another owner's listing", async () => {
    const { repos } = await property("b2", "Twin PG");
    const twin = { id: "b3", name: "Twin PG", location: { locality: "Koramangala", city: "Bangalore" } } as Parameters<typeof buildingSlugs>[1][number];
    const first = (await propertyLinks(repos, makeAuth("owner-1"))).slugs.b2;
    const second = (await buildingSlugs(repos, [twin])).get("b3");
    expect(second).toBe(`${first}-2`);
    // The building is gone: there is no page.
    expect(await resolveListing(repos, second!)).toBeNull();
    const { p } = await listing("Mine PG");
    await repos.docs("units").set("theirs", { ownerId: "owner-2", buildingId: "b3", type: "PG_HOSTEL", number: "1", listingId: p.id });
    expect(await resolveListing(repos, second!)).toBeNull();
    // Nor a room its own owner hung on somebody else's building; only when all three agree.
    await repos.docs("buildings").set("b3", building("b3", "owner-2", "Twin PG"));
    await repos.docs("units").merge("theirs", { ownerId: "owner-1" });
    expect(await resolveListing(repos, second!)).toMatchObject({ id: null, whole: { rooms: [] } });
    await repos.docs("buildings").merge("b3", { ownerId: "owner-1" });
    expect(await resolveListing(repos, second!)).toMatchObject({ id: p.id });
  });
});
