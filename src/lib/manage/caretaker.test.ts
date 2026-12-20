import type { Firestore } from "firebase/firestore";
import { describe, expect, test } from "vitest";
import { TENANT_CANT_CARETAKE, WorkerError, caretakerInvitesFrom, createManageRepo } from "./repo";

/** A repository whose Worker answers `type` with `answer`; Firestore is never reached. */
const repoAnswering = (answer: () => Record<string, unknown>) =>
  createManageRepo({ db: {} as Firestore, uid: () => "me", now: () => 0, event: () => {}, call: async () => answer() });
const refusing = (status: number, code: string) =>
  repoAnswering(() => {
    throw new WorkerError(status, code);
  });

describe("caretaker invites from the Worker", () => {
  test("keeps the well-formed invites; blocked only when it says a tenant", () => {
    const invite = { buildingId: "b1", name: "Green Nest", area: "Kondapur", ownerName: "Meera" };
    expect(caretakerInvitesFrom({ invites: [invite, { name: "no id" }, "junk"] })).toEqual({ invites: [invite], blockedAsTenant: false });
    expect(caretakerInvitesFrom({ invites: [invite], blocked: "tenant" })).toEqual({ invites: [invite], blockedAsTenant: true });
    expect(caretakerInvitesFrom({ invites: [invite], blocked: "something" }).blockedAsTenant).toBe(false);
    expect(caretakerInvitesFrom({})).toEqual({ invites: [], blockedAsTenant: false });
  });

  test("a sign-in without an email has none", async () => {
    expect(await refusing(403, "no_email").caretakerInvites()).toEqual({ invites: [], blockedAsTenant: false });
  });
});

describe("accepting a caretaker invite", () => {
  test("someone living in a place as a tenant is told why not", async () => {
    await expect(refusing(409, "is_tenant").acceptCaretaker("b1")).rejects.toThrow(TENANT_CANT_CARETAKE);
    expect(TENANT_CANT_CARETAKE).toBe("You’re living in a place as a tenant on EasyStay, so you can’t also be a caretaker. You can accept once your stay ends.");
  });

  test("a tenant of this very place still hears it's this place", async () => {
    await expect(refusing(409, "tenant_here").acceptCaretaker("b1")).rejects.toThrow(/live here as a tenant/);
    await expect(refusing(409, "own_building").acceptCaretaker("b1")).rejects.toThrow(/your own property/);
  });
});
