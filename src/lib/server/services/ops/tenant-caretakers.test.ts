import { expect, test } from "vitest";
import { caretakersOf, tenantCaretakers, type CaretakerBuilding, type StayDoc } from "./tenant-caretakers";

const NOW = 1_800_000_000_000;
const LATER = NOW + 86_400_000;

const building = (id: string, ownerId: string, members: Record<string, unknown>, teamUntil: unknown = LATER): CaretakerBuilding => ({
  id,
  ownerId,
  name: `Name ${id}`,
  members: { [ownerId]: "owner", ...members },
  teamUntil,
});
const stay = (id: string, buildingId: string, linkedUid: unknown, leftAt: unknown = null): StayDoc => ({ id, buildingId, linkedUid, leftAt });

test("a caretaker with a live stay elsewhere is reported, with both sides named", () => {
  const out = tenantCaretakers([building("b1", "own1", { c: "caretaker" }), building("b2", "own2", {})], [stay("t1", "b2", "c")], NOW);
  expect(out).toEqual([
    {
      uid: "c",
      caretakes: [{ buildingId: "b1", building: "Name b1", ownerId: "own1", paused: false }],
      stays: [{ tenancyId: "t1", buildingId: "b2", building: "Name b2", sameBuilding: false }],
      paused: false,
      sameBuilding: false,
    },
  ]);
});

test("a live stay in the building they caretake is flagged, and listed first", () => {
  const out = tenantCaretakers(
    [building("b1", "own1", { a: "caretaker", z: "caretaker" }), building("b2", "own2", {})],
    [stay("t1", "b2", "a"), stay("t2", "b1", "z")],
    NOW,
  );
  expect(out.map((p) => [p.uid, p.sameBuilding])).toEqual([["z", true], ["a", false]]);
  expect(out[0].stays[0]).toEqual({ tenancyId: "t2", buildingId: "b1", building: "Name b1", sameBuilding: true });
});

test("someone removed as caretaker (left only in memberNames) is not counted", () => {
  const b = { ...building("b1", "own1", {}), memberNames: { c: "Old Caretaker" } };
  expect(tenantCaretakers([b], [stay("t1", "b1", "c")], NOW)).toEqual([]);
});

test("an ended stay is not counted; a stay with leftAt missing is", () => {
  const buildings = [building("b1", "own1", { c: "caretaker", d: "caretaker" })];
  expect(tenantCaretakers(buildings, [stay("t1", "b2", "c", NOW - 1)], NOW)).toEqual([]);
  expect(tenantCaretakers(buildings, [{ id: "t2", buildingId: "b2", linkedUid: "d" }], NOW).map((p) => p.uid)).toEqual(["d"]);
});

test("a stay nobody is linked to, or linked to someone else, is not counted", () => {
  const buildings = [building("b1", "own1", { c: "caretaker" })];
  expect(tenantCaretakers(buildings, [stay("t1", "b1", null), stay("t2", "b1", ""), stay("t3", "b1", "other")], NOW)).toEqual([]);
});

test("an owner listed on their own building is not a caretaker", () => {
  const own = { id: "b1", ownerId: "o", name: "Mine", members: { o: "caretaker" }, teamUntil: LATER };
  expect(caretakersOf([own], NOW).size).toBe(0);
  expect(tenantCaretakers([own], [stay("t1", "b2", "o")], NOW)).toEqual([]);
});

test("only the exact value caretaker counts", () => {
  const b = building("b1", "own1", { a: "owner", b: "Caretaker", c: true, d: "tenant" });
  expect(tenantCaretakers([b], ["a", "b", "c", "d"].map((u, i) => stay(`t${i}`, "b2", u)), NOW)).toEqual([]);
});

test("a paused caretaker still counts, and is paused only when every building is", () => {
  const buildings = [
    building("b1", "own1", { c: "caretaker" }, NOW), // teamUntil == now: paused
    building("b2", "own2", { c: "caretaker", d: "caretaker" }), // missing teamUntil below for d's
    { ...building("b3", "own3", { d: "caretaker" }), teamUntil: undefined },
  ];
  const out = tenantCaretakers(buildings, [stay("t1", "b9", "c"), stay("t2", "b9", "d")], NOW);
  const c = out.find((p) => p.uid === "c")!;
  const d = out.find((p) => p.uid === "d")!;
  expect(c.caretakes.map((x) => [x.buildingId, x.paused])).toEqual([["b1", true], ["b2", false]]);
  expect(c.paused).toBe(false);
  expect(d.caretakes.map((x) => [x.buildingId, x.paused])).toEqual([["b2", false], ["b3", true]]);

  const allPaused = tenantCaretakers([building("b1", "own1", { c: "caretaker" }, NOW - 1)], [stay("t1", "b9", "c")], NOW);
  expect(allPaused[0].paused).toBe(true);
});

test("teamUntil as a Firestore Timestamp is read", () => {
  const ts = (v: number) => ({ toMillis: () => v });
  const out = caretakersOf([building("b1", "own1", { c: "caretaker" }, ts(LATER)), building("b2", "own2", { c: "caretaker" }, ts(NOW - 1))], NOW);
  expect(out.get("c")!.map((x) => x.paused)).toEqual([false, true]);
});

test("several stays and buildings are all listed; an unknown building is named by its id", () => {
  const out = tenantCaretakers(
    [building("b1", "own1", { c: "caretaker" }), building("b2", "own2", { c: "caretaker" })],
    [stay("t1", "b2", "c"), stay("t2", "gone", "c")],
    NOW,
  );
  expect(out).toHaveLength(1);
  expect(out[0].caretakes.map((x) => x.buildingId)).toEqual(["b1", "b2"]);
  expect(out[0].stays).toEqual([
    { tenancyId: "t1", buildingId: "b2", building: "Name b2", sameBuilding: true },
    { tenancyId: "t2", buildingId: "gone", building: "gone", sameBuilding: false },
  ]);
  expect(out[0].sameBuilding).toBe(true);
});

test("buildings with no members, or members that aren't a map, are skipped", () => {
  const odd: CaretakerBuilding[] = [{ id: "b1", ownerId: "o" }, { id: "b2", ownerId: "o", members: "nope" }, { id: "b3", ownerId: "o", members: null }];
  expect(caretakersOf(odd, NOW).size).toBe(0);
});
