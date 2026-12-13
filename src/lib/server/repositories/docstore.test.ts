import { expect, test } from "vitest";
import { memoryDocStore } from "./docstore";

type Row = { id: string; role?: string; plan?: { activeUntil: number }; leftAt?: number | null };

test("count applies every filter, including dotted paths and ranges", async () => {
  const users = memoryDocStore<Row>("count-test-users");
  await users.set("a", { role: "owner", plan: { activeUntil: 200 } });
  await users.set("b", { role: "admin", plan: { activeUntil: 50 } });
  await users.set("c", { role: "pending" });
  expect(await users.count()).toBe(3);
  expect(await users.count([["role", "in", ["owner", "admin"]]])).toBe(2);
  expect(await users.count([["plan.activeUntil", ">", 100]])).toBe(1);
});

test("count matches == null only on fields stored as null, like Firestore", async () => {
  const stays = memoryDocStore<Row>("count-test-stays");
  await stays.set("x", { leftAt: null });
  await stays.set("y", { leftAt: 5 });
  await stays.set("z", {});
  expect(await stays.count([["leftAt", "==", null]])).toBe(1);
});
