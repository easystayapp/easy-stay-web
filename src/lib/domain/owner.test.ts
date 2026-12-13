import { expect, test } from "vitest";
import type { OwnerSettings } from "./types";
import { ownerStatus } from "./owner";

const settings = { enabled: true } as OwnerSettings;

test("pending means a request is waiting in the admin queue (role pending)", () => {
  expect(ownerStatus({ role: "pending", owner: settings })).toBe("pending");
});

test("owner settings without a role never asked: show the request form, not 'pending'", () => {
  // Accounts that turned owner tools on before the request flow existed (before f19a7a4)
  // have ownerSettings but no role and no request, so the admin queue never sees them.
  expect(ownerStatus({ role: null, owner: settings })).toBe("none");
});

test("approved, blocked and never-asked stay as they were", () => {
  expect(ownerStatus({ role: "owner", owner: settings })).toBe("approved");
  expect(ownerStatus({ role: "admin", owner: settings })).toBe("approved");
  expect(ownerStatus({ role: "blocked", owner: settings })).toBe("blocked");
  expect(ownerStatus({ role: null, owner: null })).toBe("none");
  expect(ownerStatus({ role: "owner", owner: null })).toBe("none");
});
