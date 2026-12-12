import { beforeEach, expect, test } from "vitest";
import { makeProperty, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import { PATHS, type Repositories } from "@/lib/server/repositories/types";
import { ENQUIRIES_OFF, act, postMessage, sendEnquiry } from "./enquiries";

let repos: Repositories;

beforeEach(() => {
  seed({ users: [makeUser("o1", true), makeUser("s1")], properties: [makeProperty({ id: "p1", ownerId: "o1" })] });
  repos = createMemoryRepositories();
});

test("new enquiries are refused and nothing is written", async () => {
  await expect(sendEnquiry()).rejects.toMatchObject({
    code: "conflict",
    message: ENQUIRIES_OFF,
  });
  expect(await repos.docs(PATHS.enquiries).query({ where: [], limit: 10 })).toEqual([]);
});


test("old threads can't get new messages or visit changes", async () => {
  await expect(postMessage()).rejects.toMatchObject({ code: "conflict", message: ENQUIRIES_OFF });
  await expect(act()).rejects.toMatchObject({ code: "conflict", message: ENQUIRIES_OFF });
});
