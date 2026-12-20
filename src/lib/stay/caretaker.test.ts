import { describe, expect, test } from "vitest";
import { NOT_CARETAKING, caretakesAny, caretakingOf, siteRole, siteRoleLabel } from "./caretaker";

const now = 1_000_000;

test("caretakes while another owner's plan lets caretakers work", () => {
  expect(caretakesAny([{ ownerId: "o1", teamUntil: now + 1 }], "me", now)).toBe(true);
});

test("not when every place is paused, missing its end, or their own", () => {
  expect(caretakesAny([], "me", now)).toBe(false);
  expect(caretakesAny([{ ownerId: "o1", teamUntil: now }], "me", now)).toBe(false);
  expect(caretakesAny([{ ownerId: "o1", teamUntil: undefined }], "me", now)).toBe(false);
  expect(caretakesAny([{ ownerId: "me", teamUntil: now + 1 }], "me", now)).toBe(false);
});

describe("the caretaker role", () => {
  test("working while one owner's plan runs, and every other owner's place counts", () => {
    expect(caretakingOf([{ ownerId: "o1", teamUntil: now + 1 }, { ownerId: "o2", teamUntil: now }], "me", now)).toEqual({ role: "working", places: 2 });
  });

  test("paused, still a caretaker, when every plan lapsed or has no end", () => {
    expect(caretakingOf([{ ownerId: "o1", teamUntil: now }, { ownerId: "o2", teamUntil: undefined }], "me", now)).toEqual({ role: "paused", places: 2 });
  });

  test("none when nobody else lists them; their own building doesn't count", () => {
    expect(caretakingOf([], "me", now)).toEqual(NOT_CARETAKING);
    expect(caretakingOf([{ ownerId: "me", teamUntil: now + 1 }], "me", now)).toEqual({ role: "none", places: 0 });
    expect(caretakingOf([{ ownerId: "me", teamUntil: now + 1 }, { ownerId: "o1", teamUntil: now }], "me", now)).toEqual({ role: "paused", places: 1 });
  });
});

describe("the role on the public site", () => {
  const who = (p: Partial<Parameters<typeof siteRole>[0]>) => siteRole({ ownerStatus: "none", ownerToolsOn: false, caretaker: "none", living: false, ...p });

  test("owner > caretaker > owner request > tenant > seeker", () => {
    expect(who({ ownerStatus: "approved", caretaker: "working", living: true })).toBe("owner");
    expect(who({ ownerToolsOn: true })).toBe("owner");
    expect(who({ ownerStatus: "pending", caretaker: "paused", living: true })).toBe("caretaker");
    expect(who({ ownerStatus: "pending", living: true })).toBe("pendingOwner");
    expect(who({ living: true })).toBe("tenant");
    expect(who({ ownerStatus: "blocked" })).toBe("seeker");
    expect(who({})).toBe("seeker");
  });

  test("a paused caretaker says so", () => {
    expect(siteRoleLabel("caretaker", "paused")).toBe("CARETAKER · PAUSED");
    expect(siteRoleLabel("caretaker", "working")).toBe("CARETAKER");
    expect(siteRoleLabel("tenant", "none")).toBe("TENANT");
    expect(siteRoleLabel("pendingOwner", "none")).toBe("OWNER · VERIFICATION PENDING");
  });
});
