import { expect, test } from "vitest";
import { canResize, photoRoot } from "./photos";

const root = photoRoot("https://media.easystay.test/")!.href;

test("only the public photos of our own bucket are resized", () => {
  expect(root).toBe("https://media.easystay.test/properties/");
  expect(photoRoot("https://cdn.test/media")!.href).toBe("https://cdn.test/media/properties/");
  expect(canResize(`${root}u1/a.jpg`, root)).toBe(true);
  expect(canResize("/demo/photos/flat.jpg", root)).toBe(true);
  for (const src of [
    "https://media.easystay.test/owners-kyc-docs/u1/a.jpg",
    "https://media.easystay.test/payments/u1/a.jpg",
    "https://media.easystay.test/properties/../payments/u1/a.jpg",
    "https://media.easystay.test.evil.test/properties/u1/a.jpg",
    `${root}u1/a.jpg?x=1`,
    "blob:https://easystay.test/1",
    "/api/files/a.jpg",
  ]) expect(canResize(src, root), src).toBe(false);
});

test("without the bucket's address photos are shown as they are", () => {
  expect(photoRoot(undefined)).toBeNull();
  expect(photoRoot("not an address")).toBeNull();
  expect(canResize("https://media.easystay.test/properties/u1/a.jpg", "")).toBe(false);
});
