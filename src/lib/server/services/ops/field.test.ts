import { beforeEach, expect, test, vi } from "vitest";
import { makeAuth, makeUser } from "@/test/factories";
import { createMemoryRepositories, memoryStore } from "@/lib/server/repositories/memory";
import { getFileStorage } from "@/lib/server/repositories";
import type { Repositories } from "@/lib/server/repositories/types";
import type { PropertyInput } from "@/lib/domain/validation";
import { getPropertyDetail } from "../properties";
import { contactOwner } from "../engagement";
import {
  createFieldListing,
  createFieldOwner,
  createFieldUploadTicket,
  deleteFieldListing,
  deleteFieldOwner,
  fieldDashboard,
  fieldListingAction,
  fieldOwnerDetail,
  getFieldListing,
  handoverFieldOwner,
  updateFieldListing,
  updateFieldOwner,
} from "./field";
import { cancelClaimLink, claimListings, claimPreview, createClaimLink } from "./field-claims";
import { setVerified } from "./verification";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
let repos: Repositories;

/** A photo uploaded to the owner's folder, as the console's uploader leaves it. */
async function photo(ownerId: string, n: number) {
  return getFileStorage().upload(`properties/${ownerId}/p${n}.jpg`, new Uint8Array([1]), "image/jpeg");
}

async function input(ownerId: string, over: Partial<PropertyInput> = {}): Promise<PropertyInput> {
  return {
    type: "pg", sharing: "2_sharing", title: "Sri Sai PG", rent: 7500, deposit: 5000, city: "Hyderabad", locality: "Madhapur",
    address: "Plot 12, Road 3", geo: null, photos: [await photo(ownerId, 1), await photo(ownerId, 2), await photo(ownerId, 3)],
    availableFor: "male", whatsapp: "", furnishing: null, food: true, amenities: ["wifi"], electricity: null, availableFrom: null, description: "",
    ...over,
  };
}

const owner = (over: Record<string, unknown> = {}) => createFieldOwner(repos, admin, { name: "Ramesh Rao", phone: "98765 43210", ...over });
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).map((a) => a.action);

beforeEach(() => {
  repos = createMemoryRepositories();
});

test("only the team can add owners and properties", async () => {
  await expect(fieldDashboard(repos, stranger)).rejects.toThrow("Admin access required.");
  await expect(createFieldOwner(repos, stranger, { name: "A B", phone: "9876543210" })).rejects.toThrow("Admin access required.");
  await expect(createFieldListing(repos, stranger, {})).rejects.toThrow("Admin access required.");
  await expect(handoverFieldOwner(repos, stranger, "fo_x", { account: "a@b.c" })).rejects.toThrow("Admin access required.");
});

test("an owner needs a name and an Indian mobile number, and a number is added once", async () => {
  await expect(createFieldOwner(repos, admin, { name: "R", phone: "12345" })).rejects.toMatchObject({ details: { name: expect.any(String), phone: expect.any(String) } });
  const o = await owner({ whatsapp: "98765 43210", email: " Ramesh@Example.com " });
  expect(o).toMatchObject({ name: "Ramesh Rao", phone: "+919876543210", whatsapp: null, email: "ramesh@example.com", listings: 0, linkedUid: null });
  expect(o.id.startsWith("fo_")).toBe(true);
  await expect(owner({ name: "Someone Else", phone: "+91 9876543210" })).rejects.toThrow("already in the list");
});

test("a property added for an owner is live at once, with the owner's number as its contact", async () => {
  const o = await owner();
  const d = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id), verified: true, verifiedNote: "Visited" });
  expect(d.listing).toMatchObject({ title: "Sri Sai PG", status: "active", verified: true, handedOver: false, fieldOwnerId: o.id, daysLeft: null });
  const p = (await repos.properties.get(d.listing.id))!;
  expect(p).toMatchObject({ ownerId: o.id, status: "active", contact: { phone: "+919876543210", whatsapp: null, method: "both" } });

  // Seekers see it like any listing: the owner's name, the green tick, and the number once signed in.
  const page = await getPropertyDetail(repos, p.id, null);
  expect(page.owner.name).toBe("Ramesh");
  expect(page.safety?.verified).toBe(true);
  const seeker = makeAuth("s1");
  memoryStore().users.set("s1", makeUser("s1"));
  expect((await contactOwner(repos, seeker, p.id, "call")).phone).toBe("+919876543210");

  const dash = await fieldDashboard(repos, admin);
  expect(dash.owners[0]).toMatchObject({ id: o.id, listings: 1, liveListings: 1 });
  expect(dash.listings.map((l) => l.id)).toEqual([p.id]);
  expect(await audits()).toEqual(expect.arrayContaining(["field_owner.create", "field_listing.create"]));
});

test("a property must be complete to be added, and its photos must be the owner's uploads", async () => {
  const o = await owner();
  await expect(createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id, { rent: null }) })).rejects.toThrow("monthly rent");
  const other = await owner({ name: "Other Owner", phone: "9000000001" });
  await expect(createFieldListing(repos, admin, { ownerId: o.id, input: await input(other.id) })).rejects.toThrow("Upload photos");
  await expect(createFieldListing(repos, admin, { ownerId: "u_not_field", input: await input(o.id) })).rejects.toThrow("isn’t in the list");
});

test("without the tick a listing is not verified, and the tick can be given and taken back", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  expect(listing.verified).toBe(false);
  expect((await getPropertyDetail(repos, listing.id, null)).safety?.verified ?? false).toBe(false);
  await setVerified(repos, admin, listing.id, { verified: true, note: "Visited 20 Dec" });
  expect((await getPropertyDetail(repos, listing.id, null)).safety?.verified).toBe(true);
  expect((await getFieldListing(repos, admin, listing.id)).listing.verified).toBe(true);
  await setVerified(repos, admin, listing.id, { verified: false });
  expect((await getPropertyDetail(repos, listing.id, null)).safety?.verified).toBe(false);
  await expect(setVerified(repos, stranger, listing.id, { verified: true })).rejects.toThrow("Admin access required.");
});

test("the team can edit, pause, resume, mark rented and repost what it added", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  const id = listing.id;
  const edited = await updateFieldListing(repos, admin, id, { input: { ...(await getFieldListing(repos, admin, id)).editable.input, rent: 8200, title: "Sri Sai Men’s PG" } });
  expect(edited.listing).toMatchObject({ rent: 8200, title: "Sri Sai Men’s PG", status: "active" });
  expect((await fieldListingAction(repos, admin, id, "pause")).listing.status).toBe("paused");
  expect((await fieldListingAction(repos, admin, id, "resume")).listing.status).toBe("active");
  expect((await fieldListingAction(repos, admin, id, "mark_rented")).listing.status).toBe("rented");
  expect((await fieldListingAction(repos, admin, id, "repost")).listing).toMatchObject({ status: "active", daysLeft: null });
  await expect(fieldListingAction(repos, admin, id, "publish")).rejects.toThrow("Unknown action.");
});

test("a blocked listing can't be brought back from here", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  await fieldListingAction(repos, admin, listing.id, "pause");
  await repos.properties.update(listing.id, { adminBlocked: true, adminBlockReason: "Fake photos" });
  await expect(fieldListingAction(repos, admin, listing.id, "resume")).rejects.toThrow("blocked");
});

test("changing the owner's number changes it on their listings", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  await updateFieldOwner(repos, admin, o.id, { name: "Ramesh Rao", phone: "9123456780", whatsapp: "9000000009" });
  expect((await repos.properties.get(listing.id))!.contact).toMatchObject({ phone: "+919123456780", whatsapp: "+919000000009" });
});

test("an owner with listings can't be removed; an empty one can", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  await expect(deleteFieldOwner(repos, admin, o.id)).rejects.toThrow("listings first");
  await deleteFieldListing(repos, admin, listing.id);
  expect(await repos.properties.get(listing.id)).toBeNull();
  expect((await fieldOwnerDetail(repos, admin, o.id)).listings).toEqual([]);
  await deleteFieldOwner(repos, admin, o.id);
  await expect(fieldOwnerDetail(repos, admin, o.id)).rejects.toThrow("isn’t in the list");
});

/** An account as both stores hold it: the admin screens read the raw document, services the entity. */
async function account(uid: string, raw: Record<string, unknown>, isOwner = false) {
  memoryStore().users.set(uid, { ...makeUser(uid, isOwner), email: raw.email as string });
  await repos.docs<Raw>("users").set(uid, raw);
}

test("giving access moves the listings to the owner's account and makes it an owner", async () => {
  const o = await owner();
  const a = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id), verified: true, verifiedNote: "Visited" });
  const b = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id, { title: "Sri Sai PG Annexe" }) });
  await account("u9", { name: "Ramesh", email: "ramesh@example.com" });

  await expect(handoverFieldOwner(repos, admin, o.id, { account: "nobody@example.com" })).rejects.toThrow("No EasyStay account matches");
  const done = await handoverFieldOwner(repos, admin, o.id, { account: "ramesh@example.com" });
  expect(done).toMatchObject({ uid: "u9", listings: 2 });

  // Their account: an owner, with owner tools on and the number the team had.
  expect((await repos.docs<Raw>("users").get("u9"))!.role).toBe("owner");
  expect((await repos.users.get("u9"))!.owner).toMatchObject({ enabled: true, contactPhone: "+919876543210" });
  // Their listings, untouched apart from the owner: still live, still verified.
  for (const id of [a.listing.id, b.listing.id]) expect((await repos.properties.get(id))!).toMatchObject({ ownerId: "u9", status: "active" });
  expect((await getPropertyDetail(repos, a.listing.id, null)).safety?.verified).toBe(true);

  // The team keeps the history but can no longer change anything.
  const after = await fieldOwnerDetail(repos, admin, o.id);
  expect(after.owner.linkedUid).toBe("u9");
  expect(after.listings.every((l) => l.handedOver)).toBe(true);
  await expect(updateFieldListing(repos, admin, a.listing.id, { input: await input(o.id) })).rejects.toThrow("owner’s own account");
  await expect(fieldListingAction(repos, admin, a.listing.id, "pause")).rejects.toThrow("owner’s own account");
  await expect(createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) })).rejects.toThrow("manages their own");
  await expect(handoverFieldOwner(repos, admin, o.id, { account: "ramesh@example.com" })).rejects.toThrow("manages their own");
  expect(await audits()).toContain("field_owner.handover");
});

test("giving access keeps an existing owner's settings and refuses a blocked account", async () => {
  const o = await owner();
  await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  await account("blk", { name: "Blocked", email: "blk@example.com", role: "blocked" });
  memoryStore().users.get("blk")!.role = "blocked";
  await expect(handoverFieldOwner(repos, admin, o.id, { account: "blk@example.com" })).rejects.toThrow("blocked");

  await account("own", { name: "Rahul", email: "own@example.com", role: "owner" }, true);
  memoryStore().users.get("own")!.owner!.contactPhone = "+919111111111";
  await handoverFieldOwner(repos, admin, o.id, { account: "own" });
  expect((await repos.users.get("own"))!.owner!.contactPhone).toBe("+919111111111");
  expect((await repos.docs<Raw>("users").get("own"))!.role).toBe("owner");
  expect((await repos.properties.listByOwner("own")).length).toBe(1);
});

test("giving access is refused to an account the team blocked, even after it made its profile again", async () => {
  const o = await owner();
  await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  // Nothing on the new profile says "blocked": only the server's own note does.
  await account("blk2", { name: "Back again", email: "blk2@example.com" });
  await repos.docs<Raw>("userMeta").set("blk2", { ownerBlocked: true });
  await expect(handoverFieldOwner(repos, admin, o.id, { account: "blk2@example.com" })).rejects.toThrow("blocked from owner tools");
  expect((await repos.properties.listByOwner(o.id)).length).toBe(1);
});

/* ------------------------------------------------------------ claim links */

const tokenOf = (url: string) => url.split("/claim/")[1];

test("an owner takes over their listings with a claim link and their mobile number", async () => {
  const o = await owner({ address: "Plot 12, Road 3, Madhapur" });
  await expect(createClaimLink(repos, admin, o.id)).rejects.toThrow("Add a property");
  const a = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id), verified: true, verifiedNote: "Visited" });
  await expect(createClaimLink(repos, stranger, o.id)).rejects.toThrow("Admin access required.");

  const link = await createClaimLink(repos, admin, o.id);
  const token = tokenOf(link.url);
  expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
  // Only a fingerprint is stored: the database never holds a working link.
  expect(JSON.stringify(await repos.docs<Raw>("fieldClaims").query({ limit: 10 }))).not.toContain(token);
  expect((await fieldOwnerDetail(repos, admin, o.id)).owner.claim).toMatchObject({ expiresAt: link.expiresAt });

  // Anyone holding the link sees what it hands over, but never the number.
  const seen = await claimPreview(repos, token);
  expect(seen).toMatchObject({ status: "open", ownerName: "Ramesh", phoneHint: "10", listings: [{ id: a.listing.id, title: "Sri Sai PG" }] });
  expect(JSON.stringify(seen)).not.toContain("9876543210");

  await account("new1", { name: "", email: "ramesh@example.com" });
  memoryStore().users.get("new1")!.displayName = "";
  const me = makeAuth("new1");
  await expect(claimListings(repos, me, token, { phone: "12" })).rejects.toThrow("10-digit");
  await expect(claimListings(repos, me, token, { phone: "9000000001" })).rejects.toThrow("4 tries left");

  expect(await claimListings(repos, me, token, { phone: "98765 43210" })).toEqual({ ok: true, listings: 1 });
  // The listing is theirs, still live and verified.
  expect(await repos.properties.get(a.listing.id)).toMatchObject({ ownerId: "new1", status: "active" });
  expect((await getPropertyDetail(repos, a.listing.id, null)).safety?.verified).toBe(true);
  // The account is as an approved owner request leaves it: request on file, tools on, name filled in.
  expect((await repos.docs<Raw>("users").get("new1"))!.role).toBe("owner");
  expect(await repos.users.get("new1")).toMatchObject({
    displayName: "Ramesh Rao",
    phone: "+919876543210",
    ownerRequest: { name: "Ramesh Rao", phone: "+919876543210", address: "Plot 12, Road 3, Madhapur" },
    owner: { enabled: true, contactPhone: "+919876543210" },
  });
  expect((await fieldOwnerDetail(repos, admin, o.id)).owner).toMatchObject({ linkedUid: "new1", claim: null });
  expect(await audits()).toEqual(expect.arrayContaining(["field_owner.claim_link", "field_owner.claim"]));

  // The link is spent.
  expect((await claimPreview(repos, token)).status).toBe("used");
  await account("other", { name: "Other", email: "o@example.com" });
  await expect(claimListings(repos, makeAuth("other"), token, { phone: "9876543210" })).rejects.toThrow("already used");
});

test("a claim link ends when replaced, cancelled, expired or guessed at", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  await account("u1", { name: "U", email: "u@example.com" });
  const me = makeAuth("u1");
  const right = { phone: "9876543210" };

  const first = tokenOf((await createClaimLink(repos, admin, o.id)).url);
  const second = tokenOf((await createClaimLink(repos, admin, o.id)).url);
  expect((await claimPreview(repos, first)).status).toBe("invalid");
  await expect(claimListings(repos, me, first, right)).rejects.toThrow("doesn’t work");

  await cancelClaimLink(repos, admin, o.id);
  expect((await claimPreview(repos, second)).status).toBe("invalid");
  expect((await fieldOwnerDetail(repos, admin, o.id)).owner.claim).toBeNull();

  // Five wrong numbers end a link, even for someone who then finds the right one.
  const third = tokenOf((await createClaimLink(repos, admin, o.id)).url);
  for (let i = 0; i < 4; i++) await expect(claimListings(repos, me, third, { phone: "9000000001" })).rejects.toThrow("left");
  await expect(claimListings(repos, me, third, { phone: "9000000001" })).rejects.toThrow("stopped working");
  await expect(claimListings(repos, me, third, right)).rejects.toThrow("doesn’t work");

  const fourth = tokenOf((await createClaimLink(repos, admin, o.id)).url);
  const doc = (await repos.docs<Raw>("fieldClaims").query({ where: [["revokedAt", "==", null]], limit: 5 }))[0];
  await repos.docs<Raw>("fieldClaims").merge(doc.id, { expiresAt: Date.now() - 1 });
  expect((await claimPreview(repos, fourth)).status).toBe("expired");
  await expect(claimListings(repos, me, fourth, right)).rejects.toThrow("expired");

  expect((await claimPreview(repos, "not-a-token")).status).toBe("invalid");
  expect((await repos.properties.get(listing.id))!.ownerId).toBe(o.id);
});

test("a blocked account can't claim, and the link stays usable; an existing owner keeps their own numbers", async () => {
  const o = await owner();
  const { listing } = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id) });
  const token = tokenOf((await createClaimLink(repos, admin, o.id)).url);

  await account("blk", { name: "Blocked", email: "blk@example.com", role: "blocked" });
  memoryStore().users.get("blk")!.role = "blocked";
  await expect(claimListings(repos, makeAuth("blk"), token, { phone: "9876543210" })).rejects.toThrow("blocked");
  expect((await claimPreview(repos, token)).status).toBe("open");

  await account("own", { name: "Rahul", email: "own@example.com", role: "owner" }, true);
  const settings = memoryStore().users.get("own")!.owner!;
  settings.contactPhone = "+919111111111";
  settings.visitSlots = ["10-12"];
  await claimListings(repos, makeAuth("own"), token, { phone: "9876543210" });
  expect(await repos.properties.get(listing.id)).toMatchObject({ ownerId: "own", contact: { phone: "+919111111111" }, visitSlots: ["10-12"] });
  expect((await repos.users.get("own"))!.owner!.contactPhone).toBe("+919111111111");
});

test("a photo upload is signed for the size the file was checked at", async () => {
  const o = await owner();
  const sign = vi.spyOn(getFileStorage(), "presignUpload");
  await createFieldUploadTicket(repos, admin, { ownerId: o.id, contentType: "image/jpeg", size: 123_456 });
  expect(sign).toHaveBeenCalledWith(expect.stringContaining(`properties/${o.id}/`), "image/jpeg", 123_456);
  sign.mockRestore();
});

test("a listing the team adds is in a city EasyStay offers; one already elsewhere keeps its city", async () => {
  const o = await owner();
  await expect(createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id, { city: "Atlantis" }) })).rejects.toMatchObject({ code: "invalid_input", details: { city: expect.any(String) } });
  const d = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id, { city: "pune" }) });
  expect((await repos.properties.get(d.listing.id))!.location.city).toBe("Pune");

  // Pune is taken off the list: the listing is still edited where it is, but not moved somewhere unlisted.
  const pune = (await repos.content.listCities()).find((c) => c.id === "pune")!;
  await repos.content.upsertCity({ ...pune, active: false });
  await updateFieldListing(repos, admin, d.listing.id, { input: await input(o.id, { city: "Pune", title: "Renamed PG" }) });
  expect((await repos.properties.get(d.listing.id))!).toMatchObject({ title: "Renamed PG", location: { city: "Pune" } });
  await expect(updateFieldListing(repos, admin, d.listing.id, { input: await input(o.id, { city: "Atlantis" }) })).rejects.toMatchObject({ details: { city: expect.any(String) } });
});

test("a listing the team adds or edits gets the Verified tick only with a note of how it was confirmed", async () => {
  const o = await owner();
  const log = async (action: string) => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).filter((a) => a.action === action);
  await expect(createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id), verified: true })).rejects.toMatchObject({ code: "invalid_input", details: { verifiedNote: "required" } });
  expect((await fieldOwnerDetail(repos, admin, o.id)).listings).toHaveLength(0);

  const made = await createFieldListing(repos, admin, { ownerId: o.id, input: await input(o.id), verified: true, verifiedNote: "Visited 20 Dec" });
  expect(made.listing.verified).toBe(true);
  expect(await log("field_listing.create")).toMatchObject([{ after: { verified: true }, note: "Visited 20 Dec" }]);

  // Saved again with the tick already on: nothing more to say. Taken off: no note either.
  await updateFieldListing(repos, admin, made.listing.id, { input: await input(o.id), verified: true });
  const off = await updateFieldListing(repos, admin, made.listing.id, { input: await input(o.id), verified: false });
  expect(off.listing.verified).toBe(false);
  // Turned on again from the form: the note is asked for, and nothing is saved without it.
  await expect(updateFieldListing(repos, admin, made.listing.id, { input: await input(o.id, { title: "Changed" }), verified: true })).rejects.toMatchObject({ code: "invalid_input", details: { verifiedNote: "required" } });
  expect((await repos.properties.get(made.listing.id))!.title).toBe("Sri Sai PG");
  const on = await updateFieldListing(repos, admin, made.listing.id, { input: await input(o.id), verified: true, verifiedNote: "Owner confirmed on a call" });
  expect(on.listing.verified).toBe(true);
  expect((await log("field_listing.update")).at(-1)).toMatchObject({ before: { verified: false }, after: { verified: true }, note: "Owner confirmed on a call" });
});
