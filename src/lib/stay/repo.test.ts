import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PENDING_MESSAGE } from "@/lib/manage/models";
import { network } from "./repo";
import { StayError, stayPending } from "./stay";

describe("a tenant's request that gets no answer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const never = <T,>() => new Promise<T>(() => {});
  const caught = (work: Promise<unknown>) => work.then(() => null, (e: unknown) => e);

  test("a read failed", async () => {
    const result = caught(network(never()));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await result).toMatchObject({ kind: "network" });
  });

  test("a write is pending: it is still queued, so sending it again would make a second one", async () => {
    const result = caught(network(never(), true));
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await result;
    expect(e).toBeInstanceOf(StayError);
    expect(e).toMatchObject({ kind: "pending", message: PENDING_MESSAGE });
    expect(stayPending(e)).toBe(true);
    expect(stayPending(new StayError("network"))).toBe(false);
  });

  test("a refusal and a dropped connection still read as before", async () => {
    expect(await caught(network(Promise.reject(Object.assign(new Error("x"), { code: "permission-denied" })), true))).toMatchObject({ kind: "notFound" });
    expect(await caught(network(Promise.reject(Object.assign(new Error("x"), { code: "unavailable" })), true))).toMatchObject({ kind: "network" });
  });
});
