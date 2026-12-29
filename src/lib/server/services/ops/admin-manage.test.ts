import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import { getFileStorage } from "@/lib/server/repositories";
import type { Repositories } from "@/lib/server/repositories/types";
import { toInput } from "../mappers";
import { deleteAccount, getAccountEdit, updateAccount } from "./accounts";
import { adminListingAction, deleteAdminListing, getAdminListingEdit, updateAdminListing } from "./admin-listing-edit";
import { addAdmin, listAdminTeam, removeAdmin } from "./admin-team";
import { deleteCity, listAdminCities, saveCity, setDefaultCity } from "./cities";
import { getPage } from "../content";
import { requireAdmin } from "./guard";
import { deleteCase, deleteOwnerRequest, deletePlanRequest, deleteReports, deleteVerification } from "./records";
import { getSiteContent, saveGreetings, saveSitePage } from "./site-content";

type Raw = { id: string } & Record<string, unknown>;
const admin = { ...makeAuth("a1"), admin: true };
const stranger = makeAuth("x1");
let repos: Repositories;
const audits = async () => (await repos.docs<Raw>("auditLog").query({ limit: 100 })).map((a) => a.action);

beforeEach(() => {
  repos = createMemoryRepositories();
});

/* ---------------------------------------------------------------- listings */

async function listing(over: Parameters<typeof makeProperty>[0] = {}) {
  const photos = await Promise.all([1, 2, 3].map((n) => getFileStorage().upload(`properties/o1/l${n}.jpg`, new Uint8Array([1]), "image/jpeg")));
  const p = makeProperty({ id: "p1", ownerId: "o1", photos, status: "active", ...over });
  seed({ users: [makeUser("o1", true)], properties: [p] });
  return p;
}

test("the team can edit any owner's listing, and the owner's contact number stays theirs", async () => {
  const p = await listing();
  await expect(getAdminListingEdit(repos, stranger, "p1")).rejects.toThrow("Admin access required.");
  const d = await getAdminListingEdit(repos, admin, "p1");
  expect(d).toMatchObject({ locked: null, owner: { id: "o1" } });

  await updateAdminListing(repos, admin, "p1", { input: { ...toInput(p), title: "Corrected name", rent: 9100 }, note: "Owner asked on call" });
  const after = (await repos.properties.get("p1"))!;
  expect(after).toMatchObject({ title: "Corrected name", rent: 9100, ownerId: "o1", status: "active" });
  expect(after.contact.phone).toBe(p.contact.phone);
  await expect(updateAdminListing(repos, admin, "p1", { input: { ...toInput(p), rent: null } })).rejects.toMatchObject({ details: { rent: expect.any(String) } });
  expect(await audits()).toContain("listing.edit");
});

test("the team can pause, resume and repost a listing, and delete it with a reason", async () => {
  await listing();
  expect((await adminListingAction(repos, admin, "p1", { action: "pause" })).editable.status).toBe("paused");
  expect((await adminListingAction(repos, admin, "p1", { action: "resume" })).editable.status).toBe("active");
  await expect(adminListingAction(repos, admin, "p1", { action: "publish" })).rejects.toThrow("Unknown action");
  await repos.properties.update("p1", { adminBlocked: true, status: "paused" });
  await expect(adminListingAction(repos, admin, "p1", { action: "resume" })).rejects.toThrow("blocked");

  await expect(deleteAdminListing(repos, admin, "p1", {})).rejects.toThrow("Say why");
  await deleteAdminListing(repos, admin, "p1", { reason: "Duplicate of another listing" });
  expect(await repos.properties.get("p1")).toBeNull();
  expect(await audits()).toEqual(expect.arrayContaining(["listing.pause", "listing.resume", "listing.delete"]));
});

test("a room of a property and a listing the team added are not changed from here", async () => {
  const p = await listing({ unitId: "u1" });
  expect((await getAdminListingEdit(repos, admin, "p1")).locked).toContain("room of a property");
  await expect(updateAdminListing(repos, admin, "p1", { input: toInput(p) })).rejects.toThrow("room of a property");
  await expect(deleteAdminListing(repos, admin, "p1", { reason: "x" })).rejects.toThrow("room of a property");
  seed({ properties: [makeProperty({ id: "p2", ownerId: "fo_abc" })] });
  await expect(adminListingAction(repos, admin, "p2", { action: "pause" })).rejects.toThrow("Add properties");
});

/* ---------------------------------------------------------------- accounts */

test("the team can correct a person's name and numbers; an owner's new number reaches their listings", async () => {
  await listing();
  const before = await getAccountEdit(repos, admin, "o1");
  expect(before.owner).not.toBeNull();
  await expect(updateAccount(repos, admin, "o1", { name: "R", phone: "123", owner: { contactPhone: "" } })).rejects.toMatchObject({ details: { name: expect.any(String), phone: expect.any(String), contactPhone: expect.any(String) } });

  const saved = await updateAccount(repos, admin, "o1", { name: "Rahul Verma", phone: "98765 43210", owner: { enabled: false, contactPhone: "91234 56789", whatsappPhone: "91234 56789" } });
  expect(saved).toMatchObject({ name: "Rahul Verma", phone: "+919876543210", owner: { enabled: false, contactPhone: "+919123456789", whatsappPhone: null } });
  expect((await repos.properties.get("p1"))!.contact.phone).toBe("+919123456789");

  // Someone without owner tools has only a name and a phone number.
  seed({ users: [makeUser("s1")] });
  expect(await updateAccount(repos, admin, "s1", { name: "Asha Rao", phone: "", owner: { enabled: true, contactPhone: "9123456789" } })).toMatchObject({ name: "Asha Rao", phone: null, owner: null });
});

test("deleting an account needs a reason and is refused for an admin, a running plan or an owner with rooms", async () => {
  await listing();
  await expect(deleteAccount(repos, admin, "o1", {})).rejects.toThrow("Say why");
  await expect(deleteAccount(repos, admin, "a1", { reason: "x" })).rejects.toThrow("your own account");

  await repos.docs<Raw>("users").set("o1", { name: "Rahul", plan: { tier: "PREMIUM", activeUntil: Date.now() + 86_400_000 } });
  await expect(deleteAccount(repos, admin, "o1", { reason: "Asked by phone" })).rejects.toThrow("paid plan");
  await repos.docs<Raw>("users").set("o1", { name: "Rahul" });
  await repos.docs<Raw>("buildings").set("b1", { ownerId: "o1", name: "PG" });
  await expect(deleteAccount(repos, admin, "o1", { reason: "Asked by phone" })).rejects.toThrow("properties with rooms");
  await repos.docs<Raw>("buildings").delete("b1");

  await repos.docs<Raw>("userMeta").set("o1", { admin: true });
  await expect(deleteAccount(repos, admin, "o1", { reason: "Asked by phone" })).rejects.toThrow("is an admin");
  await repos.docs<Raw>("userMeta").delete("o1");

  expect(await deleteAccount(repos, admin, "o1", { reason: "Asked by phone" })).toMatchObject({ ok: true, listings: 1 });
  expect(await repos.properties.get("p1")).toBeNull();
  // The whole profile goes, not just four fields of it.
  expect(await repos.users.get("o1")).toBeNull();
  expect(await getFileStorage().stat("properties/o1/l1.jpg")).toBeNull();
  expect(await audits()).toContain("user.delete");
});

/* ------------------------------------------------------------------ cities */

test("cities can be added, edited, turned off, made the default and deleted", async () => {
  await expect(listAdminCities(repos, stranger)).rejects.toThrow("Admin access required.");
  await expect(saveCity(repos, admin, null, { label: "P", state: "", localities: [] })).rejects.toMatchObject({ details: { label: expect.any(String), state: expect.any(String), localities: expect.any(String) } });

  let list = await saveCity(repos, admin, null, { label: "Testpur", state: "Maharashtra", localities: [" Baner ", "baner", "Wakad", ""], popular: ["wakad", "Nowhere"] });
  const made = list.items.find((c) => c.id === "testpur")!;
  expect(made).toMatchObject({ name: "Testpur", label: "Testpur", localities: ["Baner", "Wakad"], popular: ["Wakad"], active: true, listings: 0 });
  await expect(saveCity(repos, admin, null, { label: "testpur", state: "Maharashtra", localities: ["Baner"] })).rejects.toThrow("already in the list");

  // The name on listings is fixed; the label and the localities change.
  list = await saveCity(repos, admin, "testpur", { label: "Testpur City", name: "Something else", state: "Maharashtra", localities: ["Baner", "Wakad", "Hinjewadi"], popular: [], order: 3, active: true });
  expect(list.items.find((c) => c.id === "testpur")!).toMatchObject({ name: "Testpur", label: "Testpur City", localities: ["Baner", "Wakad", "Hinjewadi"], order: 3 });

  list = await setDefaultCity(repos, admin, "testpur");
  expect(list.items.find((c) => c.id === "testpur")!.isDefault).toBe(true);
  await expect(saveCity(repos, admin, "testpur", { label: "Testpur City", state: "Maharashtra", localities: ["Baner"], active: false })).rejects.toThrow("default city");
  await expect(deleteCity(repos, admin, "testpur")).rejects.toThrow("default city");

  list = await saveCity(repos, admin, null, { label: "Samplegarh", state: "Maharashtra", localities: ["Dharampeth"], active: false });
  await expect(setDefaultCity(repos, admin, "samplegarh")).rejects.toThrow("Turn this city on");
  await repos.docs<Raw>("properties").set("raw1", { city: "Samplegarh" });
  await expect(deleteCity(repos, admin, "samplegarh")).rejects.toThrow("Turn the city off instead");
  await repos.docs<Raw>("properties").delete("raw1");
  list = await deleteCity(repos, admin, "samplegarh");
  expect(list.items.some((c) => c.id === "samplegarh")).toBe(false);
  expect(await audits()).toEqual(expect.arrayContaining(["city.add", "city.edit", "city.default", "city.delete"]));
});

/* -------------------------------------------------------------- admin team */

test("a super admin adds and removes admins; an added admin can't change the team", async () => {
  await repos.docs<Raw>("users").set("u2", { name: "Meera", email: "meera@example.com" });
  await expect(addAdmin(repos, admin, { email: "nobody@example.com" })).rejects.toThrow("No EasyStay account");
  await expect(addAdmin(repos, admin, { email: "not-an-email" })).rejects.toThrow("Enter their email");

  const team = await addAdmin(repos, admin, { email: "meera@example.com" });
  expect(team.canManage).toBe(true);
  expect(team.items).toEqual(expect.arrayContaining([expect.objectContaining({ uid: "u2", kind: "added", email: "meera@example.com" }), expect.objectContaining({ uid: "a1", kind: "super", self: true })]));
  await expect(addAdmin(repos, admin, { email: "meera@example.com" })).rejects.toThrow("already an admin");

  // Meera can now use the console, but not change who else can.
  const meera = makeAuth("u2");
  await requireAdmin(repos, meera);
  expect((await listAdminTeam(repos, meera)).canManage).toBe(false);
  await expect(addAdmin(repos, meera, { email: "x@example.com" })).rejects.toThrow("Only a super admin");
  await expect(removeAdmin(repos, meera, "a1")).rejects.toThrow("Only a super admin");

  await expect(removeAdmin(repos, admin, "a1")).rejects.toThrow("remove yourself");
  await repos.docs<Raw>("users").set("u3", { name: "Root", email: "root@example.com", superAdmin: true });
  await expect(removeAdmin(repos, admin, "u3")).rejects.toThrow("Firebase console");
  const after = await removeAdmin(repos, admin, "u2");
  expect(after.items.some((m) => m.uid === "u2")).toBe(false);
  await expect(requireAdmin(repos, meera)).rejects.toThrow("Admin access required.");
  expect(await audits()).toEqual(expect.arrayContaining(["admin.add", "admin.remove"]));
});

/* ------------------------------------------------- records and site content */

test("only a super admin deletes cases, reports, submissions and requests, each with a reason", async () => {
  await repos.docs<Raw>("userMeta").set("u7", { admin: true });
  const added = makeAuth("u7");
  await repos.docs<Raw>("cases").set("c1", { kind: "report", status: "open", targetType: "property", targetId: "p1", reason: "fake" });
  await repos.docs<Raw>("reports").set("r1", { propertyId: "p1", status: "OPEN" });
  await repos.docs<Raw>("reports").set("r2", { propertyId: "p1", status: "DONE" });
  await repos.docs<Raw>("verifications").set("v1", { kind: "kyc", status: "pending", ownerId: "o1", subjectId: "o1", files: [] });
  await repos.docs<Raw>("users").set("s1", { name: "Asha", role: "pending", ownerRequest: { name: "Asha" }, ownerRequestedAt: 1, approvalNotice: "waiting" });
  await repos.docs<Raw>("users").set("o9", { name: "Owner", role: "owner" });
  await repos.docs<Raw>("planRequests").set("s1", { tier: "PREMIUM" });

  await expect(deleteCase(repos, added, "c1", { reason: "x" })).rejects.toThrow("Only a super admin");
  await expect(deleteCase(repos, admin, "c1", {})).rejects.toThrow("Say why");

  await deleteCase(repos, admin, "c1", { reason: "Test case" });
  expect(await repos.docs<Raw>("cases").get("c1")).toBeNull();
  expect(await deleteReports(repos, admin, "p1", { reason: "Spam" })).toMatchObject({ deleted: 2 });
  await deleteVerification(repos, admin, "v1", { reason: "Uploaded twice" });
  expect(await repos.docs<Raw>("verifications").get("v1")).toBeNull();

  await expect(deleteOwnerRequest(repos, admin, "o9", { reason: "x" })).rejects.toThrow("waiting or was rejected");
  await deleteOwnerRequest(repos, admin, "s1", { reason: "Asked by mistake" });
  expect(await repos.docs<Raw>("users").get("s1")).toEqual({ id: "s1", name: "Asha" });
  await deletePlanRequest(repos, admin, "s1", { reason: "Asked by mistake" });
  expect(await repos.docs<Raw>("planRequests").get("s1")).toBeNull();
  expect(await audits()).toEqual(expect.arrayContaining(["case.delete", "report.delete", "verification.delete", "owner_request.delete", "plan_request.delete"]));
});

test("the Help and About pages and the WhatsApp messages can be edited; legal pages can't", async () => {
  const before = await getSiteContent(repos, admin);
  expect(before.pages.map((p) => p.slug)).toEqual(["help", "about"]);
  await expect(saveSitePage(repos, admin, "terms", { title: "Terms", sections: [{ heading: "x", paragraphs: ["y"] }] })).rejects.toThrow("can’t be edited here");
  await expect(saveSitePage(repos, admin, "help", { title: "Help", sections: [{ heading: "", paragraphs: [], items: [] }] })).rejects.toThrow("at least one section");

  const saved = await saveSitePage(repos, admin, "help", { title: "Help centre", intro: " How EasyStay works ", sections: [{ heading: "Ratings", anchor: "Our Ratings!", paragraphs: ["One", " "], items: ["a", "b"] }] });
  expect(saved.pages[0]).toEqual({ slug: "help", title: "Help centre", intro: "How EasyStay works", sections: [{ heading: "Ratings", anchor: "our-ratings", paragraphs: ["One"], items: ["a", "b"] }] });
  expect((await getPage(repos, "help"))!.title).toBe("Help centre");

  await expect(saveGreetings(repos, admin, { greetings: { pg: "Hi" } })).rejects.toThrow("each kind");
  const g = await saveGreetings(repos, admin, { greetings: { pg: "Hi, is this {noun} free?", room: "Room?", flat: "Flat?", hotel: "Hotel?" } });
  expect(g.greetings.pg).toBe("Hi, is this {noun} free?");
  expect((await repos.content.getDoc("app"))!.defaultCityId).toBe((await repos.content.getDoc("app"))!.defaultCityId || "");
});

test("an edit by the team keeps a listing in a city EasyStay offers, or in the one it is already in", async () => {
  const base = makeProperty({ id: "p0", ownerId: "o1" });
  const p = await listing({ location: { ...base.location, city: "Mysuru" } });
  await updateAdminListing(repos, admin, "p1", { input: { ...toInput(p), title: "Corrected name" } });
  expect((await repos.properties.get("p1"))!).toMatchObject({ title: "Corrected name", location: { city: "Mysuru" } });
  await expect(updateAdminListing(repos, admin, "p1", { input: { ...toInput(p), city: "Atlantis" } })).rejects.toMatchObject({ code: "invalid_input", details: { city: expect.any(String) } });
  await updateAdminListing(repos, admin, "p1", { input: { ...toInput(p), city: "hyderabad" } });
  expect((await repos.properties.get("p1"))!.location.city).toBe("Hyderabad");
});

test("a locked listing's refusal says which kind of lock it is", async () => {
  seed({
    users: [makeUser("o1", true)],
    properties: [makeProperty({ id: "pt", ownerId: "fo_abc" }), makeProperty({ id: "pr", ownerId: "o1", unitId: "u1" })],
  });
  await expect(updateAdminListing(repos, admin, "pt", { input: {} })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("The team added this listing."), details: { reason: "team_added" } });
  await expect(updateAdminListing(repos, admin, "pr", { input: {} })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("room of a property"), details: { reason: "room_of_property" } });
});
