import { expect, test } from "vitest";
import { readListReturn } from "./list-return";

const kept = (href: string, len: number) => JSON.stringify({ href, len });

test("a detail page opened straight from its list goes back with Back, to the list as it was filtered", () => {
  // The list was the 4th entry of the tab's history; opening a row made a 5th.
  expect(readListReturn(kept("/buildings?view=vacant&f=koramangala", 4), 5, "/buildings")).toEqual({ href: "/buildings?view=vacant&f=koramangala", isPrevious: true });
});

test("reached any other way, the link still carries the list's filters but does not use Back", () => {
  // From the list to the property, on to its editor and back by a link: the list is three entries behind.
  expect(readListReturn(kept("/buildings?owner=u1", 4), 7, "/buildings")).toEqual({ href: "/buildings?owner=u1", isPrevious: false });
});

test("nothing kept, or something that is not this list, falls back to the plain link", () => {
  const plain = { href: "/buildings", isPrevious: false };
  expect(readListReturn(null, 3, "/buildings")).toEqual(plain);
  expect(readListReturn("not json", 3, "/buildings")).toEqual(plain);
  expect(readListReturn(kept("/users?f=x", 2), 3, "/buildings")).toEqual(plain);
  expect(readListReturn(kept("//evil.example/buildings", 2), 3, "/buildings")).toEqual(plain);
  expect(readListReturn(kept("/buildings-old", 2), 3, "/buildings")).toEqual(plain);
  expect(readListReturn(JSON.stringify({ href: 7, len: "2" }), 3, "/buildings")).toEqual(plain);
});
