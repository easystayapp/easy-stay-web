import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PENDING_MESSAGE } from "@/lib/manage/models";
import { VisitError, write } from "./client";

describe("a visit request that gets no answer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const caught = (work: Promise<unknown>) => work.then(() => null, (e: unknown) => e);

  test("is pending, not failed: Firestore still holds it and booking again isn't needed", async () => {
    const result = caught(write(new Promise<void>(() => {})));
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await result;
    expect(e).toBeInstanceOf(VisitError);
    expect(e).toMatchObject({ kind: "pending", message: PENDING_MESSAGE });
  });

  test("a refusal is still a failure, in words", async () => {
    const e = await caught(write(Promise.reject(Object.assign(new Error("x"), { code: "permission-denied" }))));
    expect(e).toMatchObject({ kind: "failed" });
    expect((e as Error).message).toContain("can’t be booked");
    expect(await caught(write(Promise.reject(Object.assign(new Error("x"), { code: "unavailable" }))))).toMatchObject({ kind: "failed", message: expect.stringContaining("No connection") });
  });
});
