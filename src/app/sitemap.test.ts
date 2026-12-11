import { expect, test } from "vitest";
import { makeProperty, seed } from "@/test/factories";
import sitemap from "./sitemap";

test("the sitemap never lists a blocked listing", async () => {
  seed({ properties: [makeProperty({ id: "live1" }), makeProperty({ id: "blocked1", adminBlocked: true, adminBlockReason: "Fake photos" })] });
  const urls = (await sitemap()).map((e) => e.url);
  expect(urls.some((u) => u.endsWith("/properties/live1"))).toBe(true);
  expect(urls.some((u) => u.endsWith("/properties/blocked1"))).toBe(false);
});
