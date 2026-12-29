import { beforeEach, expect, test } from "vitest";
import { makeAuth, makeUser, seed } from "@/test/factories";
import { createMemoryRepositories } from "@/lib/server/repositories/memory";
import type { Repositories } from "@/lib/server/repositories/types";
import { USER_LIMITS } from "../rate-limit";
import { createUploadTicket, uploadThroughServer } from "./media";

let repos: Repositories;
const jpg = { contentType: "image/jpeg", size: 1000 };

beforeEach(() => {
  seed({ users: [makeUser("o1", true), makeUser("o2", true), makeUser("s1")] });
  repos = createMemoryRepositories();
});

test("an owner gets a set number of upload tickets an hour, then a clear refusal", async () => {
  expect(USER_LIMITS.uploads.max).toBe(60);
  for (let i = 0; i < USER_LIMITS.uploads.max; i++) await createUploadTicket(repos, makeAuth("o1"), jpg);
  await expect(createUploadTicket(repos, makeAuth("o1"), jpg)).rejects.toMatchObject({ code: "not_eligible", message: USER_LIMITS.uploads.message });
  // The fallback upload through the server counts against the same hour.
  const file = new File([new Uint8Array(10)], "a.jpg", { type: "image/jpeg" });
  await expect(uploadThroughServer(repos, makeAuth("o1"), file)).rejects.toMatchObject({ code: "not_eligible" });
  // Another owner is not affected.
  await expect(createUploadTicket(repos, makeAuth("o2"), jpg)).resolves.toMatchObject({ mode: "server" });
});

test("requests that are refused anyway don't use up the hour", async () => {
  for (let i = 0; i < USER_LIMITS.uploads.max + 5; i++) {
    await expect(createUploadTicket(repos, makeAuth("o1"), { contentType: "text/html", size: 10 })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(createUploadTicket(repos, makeAuth("s1"), jpg)).rejects.toMatchObject({ code: "forbidden" });
  }
  await expect(createUploadTicket(repos, makeAuth("o1"), jpg)).resolves.toBeTruthy();
});
